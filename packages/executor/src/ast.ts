import { parse } from 'acorn';
import { ExecutorError, errorLocation, syntaxMessage } from './errors.js';

export interface AstNode {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number; column: number }; end: { line: number; column: number } };
  [key: string]: unknown;
}

export interface ValidatedProgram extends AstNode {
  type: 'Program';
  body: AstNode[];
}

export const HELPER_NAMES = new Set([
  'ObjectId',
  'ISODate',
  'Date',
  'NumberInt',
  'NumberLong',
  'NumberDecimal',
  'Decimal128',
  'UUID',
  'Timestamp',
  'MinKey',
  'MaxKey',
]);

const MAX_SOURCE_BYTES = 10 * 1024;
const MAX_STATEMENTS = 25;
const MAX_AST_DEPTH = 100;
const MAX_AST_NODES = 5000;
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Parse and validate the entire program before any statement can reach the database. */
export function parseAndValidate(source: string): ValidatedProgram {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
    throw new ExecutorError('SOURCE_TOO_LARGE', 'Queries must be 10 KB or smaller.');
  }

  let program: AstNode;
  try {
    program = parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'script',
      locations: true,
      allowHashBang: false,
    }) as unknown as AstNode;
  } catch (error) {
    const formatted = syntaxMessage(error);
    throw new ExecutorError('SYNTAX_ERROR', formatted.message, formatted.location);
  }

  if (program.type !== 'Program' || !Array.isArray(program.body)) {
    throw new ExecutorError('SYNTAX_ERROR', 'Could not parse this query.');
  }
  if (program.body.length > MAX_STATEMENTS) {
    throw new ExecutorError(
      'TOO_MANY_STATEMENTS',
      `A query can contain at most ${MAX_STATEMENTS} statements.`,
      errorLocation(program),
    );
  }

  const declarations = collectDeclarations(program.body as AstNode[]);
  const traversal = { nodes: 0 };
  for (const statement of program.body as AstNode[]) {
    validateNode(statement, declarations, 0, traversal);
  }
  return program as ValidatedProgram;
}

function collectDeclarations(body: AstNode[]): Set<string> {
  const declarations = new Set<string>();
  for (const statement of body) {
    if (statement.type !== 'VariableDeclaration') continue;
    if (statement.kind !== 'const' && statement.kind !== 'let') {
      throw new ExecutorError(
        'UNSAFE_SYNTAX',
        'Use `const` or `let` for variables.',
        errorLocation(statement),
      );
    }
    const declarators = asNodes(statement.declarations);
    for (const declaration of declarators) {
      const id = asNode(declaration.id);
      if (id.type !== 'Identifier' || typeof id.name !== 'string') {
        throw new ExecutorError(
          'UNSAFE_SYNTAX',
          'Only simple variable names are allowed.',
          errorLocation(id),
        );
      }
      const name = id.name;
      if (name === 'db' || HELPER_NAMES.has(name) || BLOCKED_KEYS.has(name)) {
        throw new ExecutorError(
          'UNSAFE_SYNTAX',
          'The name ' + name + ' is reserved.',
          errorLocation(id),
        );
      }
      if (declarations.has(name)) {
        throw new ExecutorError(
          'UNSAFE_SYNTAX',
          'The variable ' + name + ' is already declared.',
          errorLocation(id),
        );
      }
      declarations.add(name);
    }
  }
  return declarations;
}

function validateNode(
  node: AstNode,
  declarations: Set<string>,
  depth: number,
  traversal: { nodes: number },
): void {
  traversal.nodes++;
  if (traversal.nodes > MAX_AST_NODES) {
    throw new ExecutorError(
      'QUERY_TOO_COMPLEX',
      'This query is too complex to run.',
      errorLocation(node),
    );
  }
  if (depth > MAX_AST_DEPTH) {
    throw new ExecutorError(
      'QUERY_TOO_DEEP',
      'This query is nested too deeply.',
      errorLocation(node),
    );
  }

  const next = (child: AstNode) => validateNode(child, declarations, depth + 1, traversal);
  const list = (value: unknown) => asNodes(value).forEach(next);

  switch (node.type) {
    case 'ExpressionStatement':
      next(asNode(node.expression));
      return;
    case 'VariableDeclaration':
      if (node.kind !== 'const' && node.kind !== 'let') {
        throw new ExecutorError(
          'UNSAFE_SYNTAX',
          'Use `const` or `let` for variables.',
          errorLocation(node),
        );
      }
      list(node.declarations);
      return;
    case 'VariableDeclarator': {
      const id = asNode(node.id);
      if (id.type !== 'Identifier') {
        throw new ExecutorError(
          'UNSAFE_SYNTAX',
          'Only simple variable names are allowed.',
          errorLocation(id),
        );
      }
      if (node.init) next(asNode(node.init));
      return;
    }
    case 'EmptyStatement':
      return;
    case 'CallExpression':
      if (node.optional === true) reject(node, 'Optional calls are not supported.');
      next(asNode(node.callee));
      list(node.arguments);
      return;
    case 'MemberExpression': {
      if (node.optional === true) reject(node, 'Optional property access is not supported.');
      const object = asNode(node.object);
      const property = asNode(node.property);
      const key = staticPropertyKey(node);
      if (BLOCKED_KEYS.has(key)) reject(node, 'Property ' + key + ' is not allowed.');
      next(object);
      if (node.computed === true) next(property);
      return;
    }
    case 'NewExpression': {
      const callee = asNode(node.callee);
      if (callee.type !== 'Identifier' || callee.name !== 'Date') {
        reject(node, 'Only `new Date(...)` is allowed.');
      }
      next(callee);
      list(node.arguments);
      return;
    }
    case 'ObjectExpression':
      list(node.properties);
      return;
    case 'Property': {
      if (
        node.kind !== 'init' ||
        node.method === true ||
        (node.computed === true && !isLiteralNode(node.key))
      ) {
        reject(node, 'Object methods, accessors, and computed keys are not allowed.');
      }
      const key = propertyKey(asNode(node.key));
      if (BLOCKED_KEYS.has(key)) reject(node, 'Object key ' + key + ' is not allowed.');
      if (node.computed === true) next(asNode(node.key));
      next(asNode(node.value));
      return;
    }
    case 'ArrayExpression': {
      const elements = node.elements as unknown[];
      if (elements.some((element) => element === null)) {
        reject(node, 'Empty array slots are not supported.');
      }
      list(elements);
      return;
    }
    case 'Literal':
      if (node.regex && typeof node.regex === 'object') return;
      if (
        node.value === null ||
        typeof node.value === 'string' ||
        typeof node.value === 'number' ||
        typeof node.value === 'boolean'
      )
        return;
      reject(node, 'This literal type is not supported.');
      return;
    case 'TemplateLiteral':
      if (asNodes(node.expressions).length !== 0)
        reject(node, 'Template expressions are not allowed.');
      return;
    case 'UnaryExpression': {
      const argument = asNode(node.argument);
      if (
        node.operator !== '-' ||
        argument.type !== 'Literal' ||
        typeof argument.value !== 'number'
      ) {
        reject(node, 'Only a minus sign on a number is allowed.');
      }
      next(argument);
      return;
    }
    case 'Identifier': {
      const name = String(node.name);
      if (BLOCKED_KEYS.has(name)) reject(node, 'Identifier ' + name + ' is not allowed.');
      if (name !== 'db' && !declarations.has(name) && !HELPER_NAMES.has(name)) {
        reject(node, 'Identifier ' + name + ' is not available in this query.');
      }
      return;
    }
    default:
      reject(node, 'Syntax ' + node.type + ' is not supported.');
  }
}

function staticPropertyKey(node: AstNode): string {
  if (node.computed !== true) {
    const property = asNode(node.property);
    if (property.type !== 'Identifier' || typeof property.name !== 'string') {
      throw new ExecutorError(
        'UNSAFE_SYNTAX',
        'Property access must use a literal name.',
        errorLocation(node),
      );
    }
    return property.name;
  }
  const property = asNode(node.property);
  if (
    property.type !== 'Literal' ||
    (typeof property.value !== 'string' && typeof property.value !== 'number')
  ) {
    throw new ExecutorError(
      'UNSAFE_SYNTAX',
      'Computed property access must use a string or number literal.',
      errorLocation(node),
    );
  }
  return String(property.value);
}

function propertyKey(node: AstNode): string {
  if (node.type === 'Identifier' && typeof node.name === 'string') return node.name;
  if (
    node.type === 'Literal' &&
    (typeof node.value === 'string' || typeof node.value === 'number')
  ) {
    return String(node.value);
  }
  throw new ExecutorError(
    'UNSAFE_SYNTAX',
    'Object keys must be strings or names.',
    errorLocation(node),
  );
}

function isLiteralNode(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && (value as AstNode).type === 'Literal');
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

function reject(node: AstNode, message: string): never {
  throw new ExecutorError('UNSAFE_SYNTAX', message, errorLocation(node));
}
