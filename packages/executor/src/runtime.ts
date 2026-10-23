import {
  BSON,
  Decimal128,
  Int32,
  Long,
  MaxKey,
  MinKey,
  ObjectId,
  Timestamp,
  UUID,
  type Collection,
  type CollationOptions,
  type Db,
  type Document,
  type FindCursor,
} from 'mongodb';
import { HELPER_NAMES, parseAndValidate, type AstNode } from './ast.js';
import { ExecutorError, errorLocation } from './errors.js';
import { formatShell } from './format.js';
import { preprocess, type ShellCommand } from './preprocess.js';
import {
  assertSafeFilter,
  assertSafeInsertDocument,
  assertSafeInsertDocuments,
  assertSafeOptions,
  assertSafeUpdate,
  isRecord,
  options as optionSets,
  visibleFilter,
} from './safety.js';
import type {
  ExecutionError,
  ExecutionResult,
  ExecutorContext,
  ExecutorOutput,
  ExecutorState,
  TombstoneRegistry,
} from './types.js';

const MAX_TIME_MS = { read: 1000, write: 2000 } as const;
const MAX_INSERT_OPS = 500;
const MAX_DOCUMENT_BYTES = 64 * 1024;
const MAX_TOMBSTONES = 5000;
const MAX_CURSOR_BATCH = 20;
const MAX_CURSOR_ARRAY = 5000;
const MAX_OPERATIONS = 50;
const LF = String.fromCharCode(10);

const WRITE_METHODS = new Set([
  'insertOne',
  'insertMany',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]);

const COLLECTION_METHODS = new Set([
  'find',
  'findOne',
  'countDocuments',
  'estimatedDocumentCount',
  'distinct',
  'insertOne',
  'insertMany',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]);

const CURSOR_METHODS = new Set([
  'sort',
  'limit',
  'skip',
  'projection',
  'project',
  'hint',
  'collation',
  'toArray',
  'pretty',
  'explain',
  'count',
  'itcount',
  'size',
]);

const DB_METHODS = new Set(['getName', 'getCollectionNames', 'getCollection']);
const DB_BLOCKED_METHODS = new Set([
  'getMongo',
  'getSiblingDB',
  'adminCommand',
  'runCommand',
  'dropDatabase',
  'eval',
]);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Reports whether valid user source contains an approved write call, without executing it. */
export function sourceUsesWriteMethod(source: string): boolean {
  const program = parseAndValidate(preprocess(source).source);
  const pending: unknown[] = [...program.body];
  while (pending.length > 0) {
    const value = pending.pop();
    if (!value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      pending.push(...value);
      continue;
    }
    const node = value as AstNode;
    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      if (callee?.type === 'MemberExpression') {
        const property = callee.property as AstNode | undefined;
        const name = callee.computed ? String(property?.value) : String(property?.name);
        if (WRITE_METHODS.has(name)) return true;
      }
    }
    for (const child of Object.values(node)) {
      if (child && typeof child === 'object') pending.push(child);
    }
  }
  return false;
}

class DbHandle {}

class CollectionHandle {
  constructor(
    readonly virtualName: string,
    readonly physicalName: string,
    readonly collection: Collection<Document>,
  ) {}
}

class MethodHandle {
  constructor(
    readonly owner: DbHandle | CollectionHandle | ShellCursor | ObjectId,
    readonly name: string,
  ) {}
}

class HelperHandle {
  constructor(readonly name: string) {}
}

interface OperationCounter {
  count: number;
  touch(): void;
}

interface IterationResult {
  documents: Document[];
  hasMore: boolean;
}

class ShellCursor {
  private pending: Document | undefined;
  private hasPending = false;
  private finished = false;
  private started = false;
  private cursorOptions: Document;

  constructor(
    private readonly native: FindCursor<Document>,
    private readonly collection: Collection<Document>,
    private readonly originalFilter: Document,
    private readonly originalOptions: Document,
    private readonly counter: OperationCounter,
    private readonly context: ExecutorContext,
    private readonly tombstones: TombstoneRegistry,
    readonly virtualName: string,
  ) {
    this.cursorOptions = { ...originalOptions };
  }

  sort(value: unknown): this {
    if (!isRecord(value)) throw new ExecutorError('INVALID_ARGUMENT', 'sort() expects an object.');
    this.native.sort(value as Document);
    this.cursorOptions.sort = value;
    return this;
  }

  limit(value: unknown): this {
    const limit = checkedCursorNumber(value, 'limit', MAX_CURSOR_ARRAY);
    this.native.limit(limit);
    this.cursorOptions.limit = limit;
    return this;
  }

  skip(value: unknown): this {
    const skip = checkedCursorNumber(value, 'skip', 100_000);
    this.native.skip(skip);
    this.cursorOptions.skip = skip;
    return this;
  }

  projection(value: unknown): this {
    if (!isRecord(value))
      throw new ExecutorError('INVALID_ARGUMENT', 'projection() expects an object.');
    this.native.project(value as Document);
    this.cursorOptions.projection = value;
    return this;
  }

  hint(value: unknown): this {
    if (typeof value !== 'string' && !isRecord(value)) {
      throw new ExecutorError('INVALID_ARGUMENT', 'hint() expects an index name or key pattern.');
    }
    this.native.hint(value as string | Document);
    this.cursorOptions.hint = value;
    return this;
  }

  collation(value: unknown): this {
    if (!isRecord(value) || typeof value.locale !== 'string' || value.locale.length === 0) {
      throw new ExecutorError(
        'INVALID_ARGUMENT',
        'collation() expects an object with a locale string.',
      );
    }
    this.native.collation(value as unknown as CollationOptions);
    this.cursorOptions.collation = value;
    return this;
  }

  pretty(): this {
    return this;
  }

  async toArray(): Promise<Document[]> {
    const documents: Document[] = [];
    for (;;) {
      const document = await this.takeOne();
      if (document === null) return documents;
      documents.push(document);
      if (documents.length > MAX_CURSOR_ARRAY) {
        throw new ExecutorError(
          'RESULT_LIMIT',
          'A cursor can return at most 5,000 documents at once.',
        );
      }
    }
  }

  async nextBatch(size = MAX_CURSOR_BATCH): Promise<IterationResult> {
    const documents: Document[] = [];
    for (let index = 0; index < size; index++) {
      const document = await this.takeOne();
      if (document === null) return { documents, hasMore: false };
      documents.push(document);
    }
    const lookahead = await this.takeOne();
    if (lookahead === null) return { documents, hasMore: false };
    this.pending = lookahead;
    this.hasPending = true;
    return { documents, hasMore: true };
  }

  async count(): Promise<number> {
    this.counter.touch();
    const countOptions: Document = { maxTimeMS: this.context.mode === 'read' ? 1000 : 2000 };
    for (const key of ['collation', 'hint', 'limit', 'skip'] as const) {
      if (this.cursorOptions[key] !== undefined) countOptions[key] = this.cursorOptions[key];
    }
    return this.collection.countDocuments(this.visibleOriginalFilter() as Document, countOptions);
  }

  async size(): Promise<number> {
    let count = await this.count();
    const skip = Number(this.cursorOptions.skip ?? 0);
    count = Math.max(0, count - skip);
    const limit = Number(this.cursorOptions.limit ?? 0);
    return limit > 0 ? Math.min(count, limit) : count;
  }

  async itcount(): Promise<number> {
    let count = 0;
    for (;;) {
      const document = await this.takeOne();
      if (document === null) return count;
      count++;
      if (count > MAX_CURSOR_ARRAY) {
        throw new ExecutorError(
          'RESULT_LIMIT',
          'A cursor can return at most 5,000 documents at once.',
        );
      }
    }
  }

  async explain(verbosity?: unknown): Promise<Document> {
    this.counter.touch();
    const allowed = new Set(['queryPlanner', 'executionStats', 'allPlansExecution']);
    if (verbosity !== undefined && (typeof verbosity !== 'string' || !allowed.has(verbosity))) {
      throw new ExecutorError(
        'INVALID_ARGUMENT',
        'explain() accepts queryPlanner, executionStats, or allPlansExecution.',
      );
    }
    const cursor = this.collection.find(
      this.originalFilter,
      forceTime(this.cursorOptions, this.context),
    );
    if (verbosity === undefined) return cursor.explain();
    return cursor.explain(verbosity as 'queryPlanner' | 'executionStats' | 'allPlansExecution');
  }

  private async takeOne(): Promise<Document | null> {
    if (this.hasPending) {
      this.hasPending = false;
      const result = this.pending ?? null;
      this.pending = undefined;
      return result;
    }
    if (this.finished) return null;
    if (!this.started) {
      this.started = true;
      this.counter.touch();
    }
    const result = await this.native.next();
    if (result === null) this.finished = true;
    return result;
  }

  private visibleOriginalFilter(): Record<string, unknown> {
    return visibleFilter(this.originalFilter, this.tombstones.get(this.virtualName) ?? new Map());
  }
}

interface EvaluationEnvironment {
  values: Map<string, unknown>;
  db: DbHandle;
  context: ExecutorContext;
  tombstones: TombstoneRegistry;
  counter: OperationCounter;
  state: ExecutorState;
}

const UNINITIALIZED = Symbol('uninitialized');

/** Restricted mongosh subset. Source is parsed and fully allowlisted before the first DB call. */
export async function execute(source: string, context: ExecutorContext): Promise<ExecutionResult> {
  const startedAt = Date.now();
  const outputs: ExecutorOutput[] = [];
  const counter: OperationCounter = {
    count: 0,
    touch() {
      this.count++;
      if (this.count > MAX_OPERATIONS) {
        throw new ExecutorError(
          'OPERATION_LIMIT',
          'A query can perform at most 50 database operations.',
        );
      }
    },
  };
  const state = context.state ?? {};
  const tombstones = context.tombstones ?? new Map<string, Map<string, unknown>>();
  let lastValue: unknown;
  let statementNumber = 0;

  try {
    validateContext(context);
    const preprocessed = preprocess(source);
    const program = parseAndValidate(preprocessed.source);
    const env: EvaluationEnvironment = {
      values: new Map(),
      db: new DbHandle(),
      context,
      tombstones,
      counter,
      state,
    };
    for (const statement of program.body) {
      if (statement.type === 'VariableDeclaration') {
        for (const declaration of asNodes(statement.declarations)) {
          const id = asNode(declaration.id);
          env.values.set(String(id.name), UNINITIALIZED);
        }
      }
    }

    const body = program.body;
    let bodyIndex = 0;
    for (const command of preprocessed.commands) {
      while (bodyIndex < body.length && startLine(body[bodyIndex]!) < command.line) {
        const statement = body[bodyIndex++]!;
        statementNumber++;
        lastValue = await executeStatement(statement, env, outputs, statementNumber);
      }
      statementNumber++;
      lastValue = await executeCommand(command, env, outputs, statementNumber);
    }
    while (bodyIndex < body.length) {
      const statement = body[bodyIndex++]!;
      statementNumber++;
      lastValue = await executeStatement(statement, env, outputs, statementNumber);
    }
    return { outputs, lastValue, stats: { ms: Date.now() - startedAt, ops: counter.count } };
  } catch (error) {
    const normalized = normalizeError(error);
    return {
      outputs,
      lastValue,
      error: normalized,
      stats: { ms: Date.now() - startedAt, ops: counter.count },
    };
  }
}

async function executeStatement(
  statement: AstNode,
  env: EvaluationEnvironment,
  outputs: ExecutorOutput[],
  statementNumber: number,
): Promise<unknown> {
  if (statement.type === 'EmptyStatement') return undefined;
  if (statement.type === 'VariableDeclaration') {
    for (const declaration of asNodes(statement.declarations)) {
      const id = asNode(declaration.id);
      const name = String(id.name);
      const value = declaration.init ? await evaluate(asNode(declaration.init), env) : undefined;
      env.values.set(name, value);
    }
    return undefined;
  }
  if (statement.type !== 'ExpressionStatement') {
    throw new ExecutorError(
      'UNSAFE_SYNTAX',
      'Only expressions and variable declarations can run.',
      errorLocation(statement),
    );
  }
  const value = await evaluate(asNode(statement.expression), env);
  return appendOutput(value, env, outputs, statementNumber, 'statement');
}

async function appendOutput(
  value: unknown,
  env: EvaluationEnvironment,
  outputs: ExecutorOutput[],
  statement: number,
  kind: ExecutorOutput['kind'],
): Promise<unknown> {
  if (value instanceof ShellCursor) {
    const batch = await value.nextBatch();
    env.state.lastCursor = batch.hasMore ? value : undefined;
    const text = formatShell(batch.documents) + (batch.hasMore ? LF + 'Type "it" for more' : '');
    outputs.push({ kind, statement, text, value: batch.documents });
    return batch.documents;
  }
  outputs.push({ kind, statement, text: formatShell(value), value });
  return value;
}

async function executeCommand(
  command: ShellCommand,
  env: EvaluationEnvironment,
  outputs: ExecutorOutput[],
  statement: number,
): Promise<unknown> {
  switch (command.kind) {
    case 'showCollections': {
      const names = Object.keys(env.context.collectionMap).sort();
      const text = names.join(LF);
      outputs.push({ kind: 'command', statement, text, value: names });
      return names;
    }
    case 'showDatabases': {
      outputs.push({ kind: 'command', statement, text: 'library', value: ['library'] });
      return ['library'];
    }
    case 'useDatabase': {
      const known =
        command.database === 'library' || command.database === env.context.libraryDatabaseName;
      if (!known)
        throw new ExecutorError(
          'DATABASE_NOT_AVAILABLE',
          'Only the shared library database is available here.',
        );
      outputs.push({
        kind: 'command',
        statement,
        text: 'switched to db library',
        value: 'library',
      });
      return 'library';
    }
    case 'clear':
      outputs.push({ kind: 'clear', statement, text: '' });
      return undefined;
    case 'iterate': {
      const cursor = env.state.lastCursor;
      if (!(cursor instanceof ShellCursor)) {
        throw new ExecutorError(
          'NO_CURSOR',
          'There is no query result to continue. Run find() first.',
        );
      }
      const batch = await cursor.nextBatch();
      env.state.lastCursor = batch.hasMore ? cursor : undefined;
      const text = formatShell(batch.documents) + (batch.hasMore ? LF + 'Type "it" for more' : '');
      outputs.push({ kind: 'command', statement, text, value: batch.documents });
      return batch.documents;
    }
  }
}

async function evaluate(node: AstNode, env: EvaluationEnvironment): Promise<unknown> {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'Identifier': {
      const name = String(node.name);
      if (name === 'db') return env.db;
      if (HELPER_NAMES.has(name)) return new HelperHandle(name);
      if (!env.values.has(name)) {
        throw new ExecutorError(
          'UNKNOWN_IDENTIFIER',
          'Identifier ' + name + ' is not available.',
          errorLocation(node),
        );
      }
      const value = env.values.get(name);
      if (value === UNINITIALIZED) {
        throw new ExecutorError(
          'UNINITIALIZED_VARIABLE',
          'Variable ' + name + ' is used before it is initialized.',
          errorLocation(node),
        );
      }
      return value;
    }
    case 'ObjectExpression': {
      const object = Object.create(null) as Record<string, unknown>;
      for (const property of asNodes(node.properties)) {
        const keyNode = asNode(property.key);
        const key = property.computed
          ? String(await evaluate(keyNode, env))
          : keyNode.type === 'Identifier'
            ? String(keyNode.name)
            : String(keyNode.value);
        if (BLOCKED_KEYS.has(key))
          throw new ExecutorError(
            'UNSAFE_KEY',
            'The key ' + key + ' is not allowed.',
            errorLocation(property),
          );
        if (Object.hasOwn(object, key))
          throw new ExecutorError(
            'DUPLICATE_KEY',
            'Object key ' + key + ' appears more than once.',
            errorLocation(property),
          );
        Object.defineProperty(object, key, {
          configurable: false,
          enumerable: true,
          writable: false,
          value: await evaluate(asNode(property.value), env),
        });
      }
      return object;
    }
    case 'ArrayExpression': {
      const elements = node.elements as unknown[];
      const result: unknown[] = [];
      for (const element of elements) {
        if (element === null)
          throw new ExecutorError(
            'UNSAFE_SYNTAX',
            'Empty array slots are not supported.',
            errorLocation(node),
          );
        result.push(await evaluate(asNode(element), env));
      }
      return result;
    }
    case 'MemberExpression': {
      const object = await evaluate(asNode(node.object), env);
      const property = asNode(node.property);
      const key = node.computed ? String(await evaluate(property, env)) : String(property.name);
      if (BLOCKED_KEYS.has(key))
        throw new ExecutorError(
          'UNSAFE_KEY',
          'Property ' + key + ' is not allowed.',
          errorLocation(node),
        );
      return resolveMember(object, key, env, node);
    }
    case 'CallExpression': {
      const callee = await evaluate(asNode(node.callee), env);
      const args: unknown[] = [];
      for (const argument of node.arguments as unknown[])
        args.push(await evaluate(asNode(argument), env));
      return invoke(callee, args, env, node);
    }
    case 'NewExpression': {
      const args: unknown[] = [];
      for (const argument of node.arguments as unknown[])
        args.push(await evaluate(asNode(argument), env));
      if (args.length > 1)
        throw new ExecutorError(
          'INVALID_ARGUMENT',
          'new Date() accepts at most one argument.',
          errorLocation(node),
        );
      return args.length === 0 ? new Date() : makeDate(args[0]);
    }
    case 'UnaryExpression':
      return -Number((await evaluate(asNode(node.argument), env)) as number);
    case 'TemplateLiteral': {
      const quasis = asNodes(node.quasis);
      const value = quasis[0]!.value as { cooked?: string; raw: string };
      return value.cooked ?? value.raw;
    }
    default:
      throw new ExecutorError(
        'UNSAFE_SYNTAX',
        'Syntax ' + node.type + ' is not supported.',
        errorLocation(node),
      );
  }
}

function resolveMember(
  object: unknown,
  key: string,
  env: EvaluationEnvironment,
  node: AstNode,
): unknown {
  if (object instanceof DbHandle) {
    if (DB_METHODS.has(key)) return new MethodHandle(object, key);
    if (DB_BLOCKED_METHODS.has(key)) {
      throw new ExecutorError(
        'METHOD_BLOCKED',
        'The database method ' + key + ' is blocked.',
        errorLocation(node),
      );
    }
    if (!Object.hasOwn(env.context.collectionMap, key)) {
      throw new ExecutorError(
        'COLLECTION_NOT_AVAILABLE',
        'Collection ' + key + ' is not available in this challenge.',
        errorLocation(node),
      );
    }
    return makeCollectionHandle(key, env);
  }
  if (object instanceof CollectionHandle) {
    if (!COLLECTION_METHODS.has(key)) {
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'Collection method ' + key + ' is not available.',
        errorLocation(node),
      );
    }
    return new MethodHandle(object, key);
  }
  if (object instanceof ShellCursor) {
    if (!CURSOR_METHODS.has(key)) {
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'Cursor method ' + key + ' is not available.',
        errorLocation(node),
      );
    }
    return new MethodHandle(object, key);
  }
  if (object instanceof ObjectId) {
    if (!new Set(['getTimestamp', 'toHexString', 'equals']).has(key)) {
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'ObjectId method ' + key + ' is not available.',
        errorLocation(node),
      );
    }
    return new MethodHandle(object, key);
  }
  if (Array.isArray(object)) {
    if (key === 'length') return object.length;
    const index = Number(key);
    if (
      Number.isInteger(index) &&
      index >= 0 &&
      String(index) === key &&
      Object.hasOwn(object, key)
    ) {
      return object[index];
    }
  }
  if (isRecord(object) && Object.hasOwn(object, key)) return object[key];
  throw new ExecutorError(
    'PROPERTY_NOT_AVAILABLE',
    'Property ' + key + ' is not available on this value.',
    errorLocation(node),
  );
}

function makeCollectionHandle(virtualName: string, env: EvaluationEnvironment): CollectionHandle {
  const collectionMap = env.context.collectionMap;
  const physicalName = collectionMap[virtualName];
  const database = env.context.mode === 'read' ? env.context.libraryDb : env.context.scratchDb;
  return new CollectionHandle(
    virtualName,
    physicalName!,
    database.collection(physicalName!) as Collection<Document>,
  );
}

async function invoke(
  callable: unknown,
  args: unknown[],
  env: EvaluationEnvironment,
  node: AstNode,
): Promise<unknown> {
  if (callable instanceof HelperHandle) return invokeHelper(callable.name, args, node);
  if (!(callable instanceof MethodHandle)) {
    throw new ExecutorError(
      'NOT_CALLABLE',
      'Only approved mongosh methods can be called.',
      errorLocation(node),
    );
  }
  if (callable.owner instanceof DbHandle) return invokeDb(callable.name, args, env, node);
  if (callable.owner instanceof CollectionHandle)
    return invokeCollection(callable.owner, callable.name, args, env, node);
  if (callable.owner instanceof ShellCursor)
    return invokeCursor(callable.owner, callable.name, args, node);
  if (callable.owner instanceof ObjectId)
    return invokeObjectId(callable.owner, callable.name, args, node);
  throw new ExecutorError('NOT_CALLABLE', 'This method is not available.', errorLocation(node));
}

function invokeHelper(name: string, args: unknown[], node: AstNode): unknown {
  switch (name) {
    case 'ObjectId':
      requireArgCount(name, args, 0, 1, node);
      if (args.length === 0) return new ObjectId();
      if (typeof args[0] !== 'string')
        throw new ExecutorError(
          'INVALID_ARGUMENT',
          'ObjectId() expects a hexadecimal string.',
          errorLocation(node),
        );
      return new ObjectId(args[0]);
    case 'Date':
    case 'ISODate':
      requireArgCount(name, args, 0, 1, node);
      return args.length === 0 ? new Date() : makeDate(args[0]);
    case 'NumberInt': {
      requireArgCount(name, args, 1, 1, node);
      const value = Number(args[0]);
      if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
        throw new ExecutorError(
          'INVALID_ARGUMENT',
          'NumberInt() expects a signed 32-bit integer.',
          errorLocation(node),
        );
      }
      return new Int32(value);
    }
    case 'NumberLong': {
      requireArgCount(name, args, 1, 1, node);
      const value = args[0];
      if (typeof value === 'number' && !Number.isSafeInteger(value)) {
        throw new ExecutorError(
          'INVALID_ARGUMENT',
          'Pass NumberLong() a string when the value exceeds JavaScript safe integer range.',
          errorLocation(node),
        );
      }
      return typeof value === 'number' ? Long.fromNumber(value) : Long.fromString(String(value));
    }
    case 'NumberDecimal':
    case 'Decimal128':
      requireArgCount(name, args, 1, 1, node);
      return Decimal128.fromString(String(args[0]));
    case 'UUID':
      requireArgCount(name, args, 0, 1, node);
      return args.length === 0 ? new UUID() : new UUID(String(args[0]));
    case 'Timestamp':
      requireArgCount(name, args, 0, 2, node);
      return new Timestamp({ t: Number(args[0] ?? 0), i: Number(args[1] ?? 0) });
    case 'MinKey':
      requireArgCount(name, args, 0, 0, node);
      return new MinKey();
    case 'MaxKey':
      requireArgCount(name, args, 0, 0, node);
      return new MaxKey();
    default:
      throw new ExecutorError(
        'HELPER_NOT_AVAILABLE',
        'Helper ' + name + ' is not available.',
        errorLocation(node),
      );
  }
}

function invokeObjectId(id: ObjectId, method: string, args: unknown[], node: AstNode): unknown {
  switch (method) {
    case 'getTimestamp':
      requireArgCount(method, args, 0, 0, node);
      return id.getTimestamp();
    case 'toHexString':
      requireArgCount(method, args, 0, 0, node);
      return id.toHexString();
    case 'equals':
      requireArgCount(method, args, 1, 1, node);
      return id.equals(args[0] as string | ObjectId);
    default:
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'ObjectId method ' + method + ' is not available.',
        errorLocation(node),
      );
  }
}

async function invokeDb(
  method: string,
  args: unknown[],
  env: EvaluationEnvironment,
  node: AstNode,
): Promise<unknown> {
  switch (method) {
    case 'getName':
      requireArgCount(method, args, 0, 0, node);
      return 'library';
    case 'getCollectionNames':
      requireArgCount(method, args, 0, 0, node);
      return Object.keys(env.context.collectionMap).sort();
    case 'getCollection':
      requireArgCount(method, args, 1, 1, node);
      if (typeof args[0] !== 'string')
        throw new ExecutorError(
          'INVALID_ARGUMENT',
          'getCollection() expects a collection name.',
          errorLocation(node),
        );
      if (!Object.hasOwn(env.context.collectionMap, args[0])) {
        throw new ExecutorError(
          'COLLECTION_NOT_AVAILABLE',
          'Collection ' + args[0] + ' is not available in this challenge.',
          errorLocation(node),
        );
      }
      return makeCollectionHandle(args[0], env);
    default:
      throw new ExecutorError(
        'METHOD_BLOCKED',
        'Database method ' + method + ' is blocked.',
        errorLocation(node),
      );
  }
}

async function invokeCollection(
  handle: CollectionHandle,
  method: string,
  args: unknown[],
  env: EvaluationEnvironment,
  node: AstNode,
): Promise<unknown> {
  if (!env.context.allowedMethods.includes(method)) {
    if (env.context.mode === 'read' && WRITE_METHODS.has(method)) {
      throw new ExecutorError(
        'READ_ONLY_CHALLENGE',
        'This challenge reads the shared library; it cannot change data.',
        errorLocation(node),
      );
    }
    throw new ExecutorError(
      'METHOD_NOT_ALLOWED',
      'The method ' + method + ' is not allowed for this challenge.',
      errorLocation(node),
    );
  }
  if (WRITE_METHODS.has(method) && env.context.mode !== 'write') {
    throw new ExecutorError(
      'READ_ONLY_CHALLENGE',
      'This challenge reads the shared library; it cannot change data.',
      errorLocation(node),
    );
  }

  const collection = handle.collection;
  const tombstones = env.tombstones.get(handle.virtualName) ?? new Map<string, unknown>();
  env.tombstones.set(handle.virtualName, tombstones);
  const baseOptions = (index: number, allowed: ReadonlySet<string>) => {
    const value = args[index];
    assertSafeOptions(value, allowed);
    return forceTime((value ?? Object.create(null)) as Document, env.context);
  };

  switch (method) {
    case 'find': {
      requireArgCount(method, args, 0, 2, node);
      const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
      assertSafeFilter(filter);
      const options = baseOptions(1, optionSets.find);
      const visible = visibleFilter(filter, tombstones);
      const native = collection.find(visible as Document, options);
      return new ShellCursor(
        native,
        collection,
        filter as Document,
        options,
        env.counter,
        env.context,
        env.tombstones,
        handle.virtualName,
      );
    }
    case 'findOne': {
      requireArgCount(method, args, 0, 2, node);
      const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
      assertSafeFilter(filter);
      const options = baseOptions(1, optionSets.find);
      env.counter.touch();
      return collection.findOne(visibleFilter(filter, tombstones) as Document, options);
    }
    case 'countDocuments': {
      requireArgCount(method, args, 0, 2, node);
      const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
      assertSafeFilter(filter);
      const options = baseOptions(1, optionSets.count);
      env.counter.touch();
      return collection.countDocuments(visibleFilter(filter, tombstones) as Document, options);
    }
    case 'estimatedDocumentCount': {
      requireArgCount(method, args, 0, 1, node);
      const options = baseOptions(0, optionSets.estimated);
      env.counter.touch();
      const count = await collection.estimatedDocumentCount(options);
      return Math.max(0, count - tombstones.size);
    }
    case 'distinct': {
      requireArgCount(method, args, 1, 3, node);
      if (typeof args[0] !== 'string')
        throw new ExecutorError('INVALID_ARGUMENT', 'distinct() expects a field name.');
      const filter = (args[1] ?? Object.create(null)) as Record<string, unknown>;
      assertSafeFilter(filter);
      const options = baseOptions(2, optionSets.count);
      env.counter.touch();
      return collection.distinct(args[0], visibleFilter(filter, tombstones) as Document, options);
    }
    case 'insertOne': {
      requireArgCount(method, args, 1, 2, node);
      assertSafeInsertDocument(args[0]);
      assertDocumentSize(args[0]);
      const options = baseOptions(1, optionSets.write);
      env.counter.touch();
      const result = await collection.insertOne(args[0] as Document, options);
      return { acknowledged: result.acknowledged, insertedId: result.insertedId };
    }
    case 'insertMany': {
      requireArgCount(method, args, 1, 2, node);
      assertSafeInsertDocuments(args[0]);
      if (args[0].length > MAX_INSERT_OPS)
        throw new ExecutorError('BULK_LIMIT', 'insertMany() is limited to 500 documents.');
      args[0].forEach(assertDocumentSize);
      const options = baseOptions(1, optionSets.write);
      env.counter.touch();
      const result = await collection.insertMany(args[0] as Document[], options);
      return { acknowledged: result.acknowledged, insertedIds: result.insertedIds };
    }
    case 'updateOne':
    case 'updateMany': {
      requireArgCount(method, args, 2, 3, node);
      const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
      assertSafeFilter(filter);
      assertSafeUpdate(args[1]);
      const options = baseOptions(2, optionSets.write);
      env.counter.touch();
      const result =
        method === 'updateOne'
          ? await collection.updateOne(
              visibleFilter(filter, tombstones) as Document,
              args[1] as Document,
              options,
            )
          : await collection.updateMany(
              visibleFilter(filter, tombstones) as Document,
              args[1] as Document,
              options,
            );
      return {
        acknowledged: result.acknowledged,
        insertedId: null,
        matchedCount: result.matchedCount,
        modifiedCount: result.modifiedCount,
        upsertedCount: result.upsertedCount,
        upsertedId: result.upsertedId ?? null,
      };
    }
    case 'deleteOne':
    case 'deleteMany':
      requireArgCount(method, args, 1, 2, node);
      return emulateDelete(handle, args, method, env, node);
    case 'findOneAndDelete':
      requireArgCount(method, args, 1, 2, node);
      return emulateFindOneAndDelete(handle, args, env, node);
    default:
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'The method ' + method + ' is not implemented yet.',
        errorLocation(node),
      );
  }
}

async function emulateDelete(
  handle: CollectionHandle,
  args: unknown[],
  method: 'deleteOne' | 'deleteMany',
  env: EvaluationEnvironment,
  node: AstNode,
): Promise<Document> {
  const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
  assertSafeFilter(filter);
  const options = args[1];
  assertSafeOptions(options, optionSets.delete);
  const driverOptions = forceTime((options ?? Object.create(null)) as Document, env.context);
  const tombstones = env.tombstones.get(handle.virtualName) ?? new Map<string, unknown>();
  env.tombstones.set(handle.virtualName, tombstones);
  const visible = visibleFilter(filter, tombstones) as Document;
  env.counter.touch();

  const finder = handle.collection.find(visible, {
    maxTimeMS: driverOptions.maxTimeMS as number,
    ...(driverOptions.comment === undefined ? {} : { comment: driverOptions.comment }),
    ...(driverOptions.collation === undefined
      ? {}
      : { collation: driverOptions.collation as CollationOptions }),
    ...(driverOptions.hint === undefined ? {} : { hint: driverOptions.hint as string | Document }),
    projection: { _id: 1 },
  });
  finder.limit(method === 'deleteOne' ? 1 : Math.max(0, MAX_TOMBSTONES - tombstones.size) + 1);
  const matches = await finder.toArray();
  if (tombstones.size + matches.length > MAX_TOMBSTONES) {
    throw new ExecutorError('TOMBSTONE_LIMIT', 'Reset this copy before deleting more documents.');
  }
  for (const match of matches) {
    const id = match._id;
    tombstones.set(idKey(id), id);
  }
  return { acknowledged: true, deletedCount: matches.length };
}

async function emulateFindOneAndDelete(
  handle: CollectionHandle,
  args: unknown[],
  env: EvaluationEnvironment,
  node: AstNode,
): Promise<Document | null> {
  const filter = (args[0] ?? Object.create(null)) as Record<string, unknown>;
  assertSafeFilter(filter);
  const rawOptions = args[1] ?? Object.create(null);
  const allowed = new Set([...optionSets.delete, 'projection', 'sort']);
  assertSafeOptions(rawOptions, allowed);
  const options = forceTime(rawOptions as Document, env.context);
  const tombstones = env.tombstones.get(handle.virtualName) ?? new Map<string, unknown>();
  env.tombstones.set(handle.virtualName, tombstones);
  env.counter.touch();

  const findOptions = {
    sort: options.sort as Document | undefined,
    collation: options.collation as CollationOptions | undefined,
    hint: options.hint as string | Document | undefined,
    maxTimeMS: options.maxTimeMS as number,
  };
  const selected = await handle.collection.findOne(visibleFilter(filter, tombstones) as Document, {
    ...findOptions,
    ...(options.projection === undefined ? {} : { projection: { _id: 1 } }),
  });
  if (!selected) return null;
  if (tombstones.size >= MAX_TOMBSTONES) {
    throw new ExecutorError(
      'TOMBSTONE_LIMIT',
      'Reset this copy before deleting more documents.',
      errorLocation(node),
    );
  }
  let result: Document | null = selected;
  if (options.projection !== undefined) {
    env.counter.touch();
    result = await handle.collection.findOne(
      { _id: selected._id },
      { projection: options.projection as Document, maxTimeMS: options.maxTimeMS as number },
    );
    if (result === null) return null;
  }
  tombstones.set(idKey(selected._id), selected._id);
  return result;
}

async function invokeCursor(
  cursor: ShellCursor,
  method: string,
  args: unknown[],
  node: AstNode,
): Promise<unknown> {
  switch (method) {
    case 'sort':
      requireArgCount(method, args, 1, 1, node);
      return cursor.sort(args[0]);
    case 'limit':
      requireArgCount(method, args, 1, 1, node);
      return cursor.limit(args[0]);
    case 'skip':
      requireArgCount(method, args, 1, 1, node);
      return cursor.skip(args[0]);
    case 'projection':
    case 'project':
      requireArgCount(method, args, 1, 1, node);
      return cursor.projection(args[0]);
    case 'hint':
      requireArgCount(method, args, 1, 1, node);
      return cursor.hint(args[0]);
    case 'collation':
      requireArgCount(method, args, 1, 1, node);
      return cursor.collation(args[0]);
    case 'pretty':
      requireArgCount(method, args, 0, 0, node);
      return cursor.pretty();
    case 'toArray':
      requireArgCount(method, args, 0, 0, node);
      return cursor.toArray();
    case 'count':
      requireArgCount(method, args, 0, 0, node);
      return cursor.count();
    case 'size':
      requireArgCount(method, args, 0, 0, node);
      return cursor.size();
    case 'itcount':
      requireArgCount(method, args, 0, 0, node);
      return cursor.itcount();
    case 'explain':
      requireArgCount(method, args, 0, 1, node);
      return cursor.explain(args[0]);
    default:
      throw new ExecutorError(
        'METHOD_NOT_AVAILABLE',
        'Cursor method ' + method + ' is not available.',
        errorLocation(node),
      );
  }
}

function forceTime(options: Document, context: ExecutorContext): Document {
  return { ...options, maxTimeMS: MAX_TIME_MS[context.mode] };
}

function assertDocumentSize(value: Record<string, unknown>): void {
  const size = BSON.calculateObjectSize(value as Document);
  if (size > MAX_DOCUMENT_BYTES) {
    throw new ExecutorError(
      'DOCUMENT_TOO_LARGE',
      'Each inserted document must be 64 KB or smaller.',
    );
  }
}

function idKey(value: unknown): string {
  return BSON.EJSON.stringify(value, { relaxed: false });
}

function checkedCursorNumber(value: unknown, name: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new ExecutorError(
      'INVALID_ARGUMENT',
      name + '() must be an integer from 0 to ' + String(max) + '.',
    );
  }
  return value;
}

function makeDate(value: unknown): Date {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ExecutorError('INVALID_ARGUMENT', 'Date() expects a string or number.');
  }
  return new Date(value);
}

function requireArgCount(
  name: string,
  args: unknown[],
  min: number,
  max: number,
  node: AstNode,
): void {
  if (args.length < min || args.length > max) {
    throw new ExecutorError(
      'INVALID_ARGUMENT',
      name + '() received the wrong number of arguments.',
      errorLocation(node),
    );
  }
}

function validateContext(context: ExecutorContext): void {
  if (context.mode !== 'read' && context.mode !== 'write') {
    throw new ExecutorError('INVALID_CONTEXT', 'The challenge execution mode is invalid.');
  }
  for (const key of Object.keys(context.collectionMap)) {
    if (BLOCKED_KEYS.has(key) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw new ExecutorError(
        'INVALID_CONTEXT',
        'A challenge contains an invalid collection name.',
      );
    }
  }
}

function startLine(node: AstNode): number {
  return node.loc?.start.line ?? 1;
}

function asNode(value: unknown): AstNode {
  if (!value || typeof value !== 'object' || typeof (value as AstNode).type !== 'string') {
    throw new ExecutorError('UNSAFE_SYNTAX', 'Malformed query syntax.');
  }
  return value as AstNode;
}

function asNodes(value: unknown): AstNode[] {
  if (!Array.isArray(value)) return [];
  return value.filter((child): child is AstNode =>
    Boolean(child && typeof child === 'object' && 'type' in child),
  );
}

function normalizeError(error: unknown): ExecutionError {
  if (error instanceof ExecutorError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.location ? { location: error.location } : {}),
    };
  }
  if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
    return { code: 'DUPLICATE_KEY', message: 'MongoServerError: E11000 duplicate key error.' };
  }
  if (error instanceof Error && error.name === 'MongoServerError') {
    return { code: 'MONGO_ERROR', message: 'MongoServerError: ' + error.message.slice(0, 300) };
  }
  return { code: 'EXECUTION_ERROR', message: 'The query could not be completed.' };
}
