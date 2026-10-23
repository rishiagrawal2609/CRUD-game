import { ExecutorError } from './errors.js';

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BLOCKED_OPERATORS = new Set([
  '$where',
  '$function',
  '$accumulator',
  '$out',
  '$merge',
  '$lookup',
  '$unionWith',
  '$jsonSchema',
]);

const QUERY_OPERATORS = new Set([
  '$all',
  '$and',
  '$bitsAllClear',
  '$bitsAllSet',
  '$bitsAnyClear',
  '$bitsAnySet',
  '$elemMatch',
  '$eq',
  '$exists',
  '$expr',
  '$gt',
  '$gte',
  '$in',
  '$lt',
  '$lte',
  '$mod',
  '$ne',
  '$nin',
  '$nor',
  '$not',
  '$options',
  '$or',
  '$regex',
  '$size',
  '$type',
]);

const UPDATE_OPERATORS = new Set([
  '$addToSet',
  '$currentDate',
  '$inc',
  '$max',
  '$min',
  '$mul',
  '$pop',
  '$pull',
  '$pullAll',
  '$push',
  '$rename',
  '$set',
  '$setOnInsert',
  '$unset',
]);

const UPDATE_MODIFIERS = new Set(['$each', '$position', '$slice', '$sort']);
const PIPELINE_STAGES = new Set([
  '$addFields',
  '$project',
  '$replaceRoot',
  '$replaceWith',
  '$set',
  '$unset',
]);
const EXPRESSION_OPERATORS = new Set([
  '$abs',
  '$add',
  '$addFields',
  '$avg',
  '$arrayElemAt',
  '$cmp',
  '$concat',
  '$concatArrays',
  '$cond',
  '$divide',
  '$eq',
  '$filter',
  '$gt',
  '$gte',
  '$ifNull',
  '$in',
  '$indexOfArray',
  '$lt',
  '$lte',
  '$map',
  '$max',
  '$min',
  '$multiply',
  '$ne',
  '$project',
  '$reduce',
  '$round',
  '$set',
  '$size',
  '$slice',
  '$subtract',
  '$sum',
  '$switch',
  '$toDouble',
  '$toInt',
  '$toLower',
  '$toUpper',
  '$type',
  '$unset',
]);

const FIND_OPTIONS = new Set([
  'batchSize',
  'comment',
  'collation',
  'hint',
  'limit',
  'maxTimeMS',
  'projection',
  'skip',
  'sort',
]);
const COUNT_OPTIONS = new Set(['collation', 'comment', 'hint', 'limit', 'maxTimeMS', 'skip']);
const ESTIMATED_COUNT_OPTIONS = new Set(['comment', 'maxTimeMS']);
const WRITE_OPTIONS = new Set([
  'arrayFilters',
  'bypassDocumentValidation',
  'collation',
  'comment',
  'hint',
  'let',
  'maxTimeMS',
  'upsert',
  'writeConcern',
]);
const DELETE_OPTIONS = new Set(['collation', 'comment', 'hint', 'maxTimeMS', 'writeConcern']);
const MAX_OPTION_LIMIT = 5000;
const MAX_OPTION_SKIP = 100_000;
const MAX_BATCH_SIZE = 1000;

export const options = {
  find: FIND_OPTIONS,
  count: COUNT_OPTIONS,
  estimated: ESTIMATED_COUNT_OPTIONS,
  write: WRITE_OPTIONS,
  delete: DELETE_OPTIONS,
} as const;

export function assertSafeFilter(filter: unknown): asserts filter is Record<string, unknown> {
  if (!isRecord(filter))
    throw new ExecutorError('INVALID_QUERY', 'A query filter must be an object.');
  checkQueryDocument(filter, 0);
}

export function assertSafeUpdate(
  update: unknown,
): asserts update is Record<string, unknown> | unknown[] {
  if (Array.isArray(update)) {
    for (const stage of update) {
      if (!isRecord(stage))
        throw new ExecutorError('INVALID_UPDATE', 'Update pipeline stages must be objects.');
      const keys = Object.keys(stage);
      if (keys.length !== 1 || !PIPELINE_STAGES.has(keys[0]!)) {
        throw new ExecutorError('UNSAFE_OPERATOR', 'This update pipeline stage is not allowed.');
      }
      checkExpression(stage[keys[0]!], 0);
    }
    return;
  }
  if (!isRecord(update)) throw new ExecutorError('INVALID_UPDATE', 'An update must be an object.');
  const keys = Object.keys(update);
  if (keys.length === 0 || keys.some((key) => !UPDATE_OPERATORS.has(key))) {
    throw new ExecutorError(
      'INVALID_UPDATE',
      'Updates must use an allowed MongoDB update operator such as `$set`.',
    );
  }
  for (const [operator, value] of Object.entries(update)) {
    if (!isRecord(value))
      throw new ExecutorError(
        'INVALID_UPDATE',
        'The update operator ' + operator + ' must contain an object.',
      );
    if (operator === '$pull') {
      for (const nested of Object.values(value)) checkQueryValue(nested, 0);
    } else if (operator === '$push' || operator === '$addToSet') {
      checkUpdatePayload(value, 0, true);
    } else if (operator === '$currentDate') {
      for (const nested of Object.values(value)) {
        if (
          nested !== true &&
          (!isRecord(nested) || (nested.$type !== 'date' && nested.$type !== 'timestamp'))
        ) {
          throw new ExecutorError(
            'INVALID_UPDATE',
            '`$currentDate` only accepts true, date, or timestamp.',
          );
        }
      }
    } else if (operator === '$rename') {
      for (const nested of Object.values(value)) {
        if (typeof nested !== 'string')
          throw new ExecutorError('INVALID_UPDATE', '`$rename` targets must be strings.');
      }
    } else {
      checkUpdatePayload(value, 0, false);
    }
  }
}

export function assertSafeOptions(
  value: unknown,
  allowed: ReadonlySet<string>,
): asserts value is Record<string, unknown> {
  if (value === undefined) return;
  if (!isRecord(value)) throw new ExecutorError('INVALID_OPTIONS', 'Options must be an object.');
  for (const [key, nested] of Object.entries(value)) {
    if (BLOCKED_KEYS.has(key) || !allowed.has(key)) {
      throw new ExecutorError('UNSAFE_OPTION', 'The option ' + key + ' is not available here.');
    }
    if (key === 'maxTimeMS') continue;
    if (key === 'limit' || key === 'skip' || key === 'batchSize') {
      const max =
        key === 'limit' ? MAX_OPTION_LIMIT : key === 'skip' ? MAX_OPTION_SKIP : MAX_BATCH_SIZE;
      if (typeof nested !== 'number' || !Number.isInteger(nested) || nested < 0 || nested > max) {
        throw new ExecutorError(
          'INVALID_OPTIONS',
          key + ' must be an integer from 0 to ' + String(max) + '.',
        );
      }
      continue;
    }
    if (key === 'projection' || key === 'sort' || key === 'collation') {
      if (!isRecord(nested))
        throw new ExecutorError('INVALID_OPTIONS', key + ' must be an object.');
      if (
        key === 'collation' &&
        (typeof nested.locale !== 'string' || nested.locale.length === 0)
      ) {
        throw new ExecutorError('INVALID_OPTIONS', 'collation.locale must be a non-empty string.');
      }
      checkPlainData(nested, 0);
      continue;
    }
    if (key === 'hint') {
      if (typeof nested !== 'string' && !isRecord(nested)) {
        throw new ExecutorError('INVALID_OPTIONS', 'hint must be an index name or key pattern.');
      }
      if (isRecord(nested)) checkPlainData(nested, 0);
      continue;
    }
    if (key === 'arrayFilters') {
      if (!Array.isArray(nested))
        throw new ExecutorError('INVALID_OPTIONS', '`arrayFilters` must be an array.');
      nested.forEach((filter) => {
        if (!isRecord(filter))
          throw new ExecutorError('INVALID_OPTIONS', 'Each array filter must be an object.');
        checkQueryDocument(filter, 0);
      });
    } else if (key === 'let') {
      checkExpression(nested, 0);
    } else {
      checkPlainData(nested, 0);
    }
  }
}

export function assertSafeInsertDocument(value: unknown): asserts value is Record<string, unknown> {
  if (!isRecord(value))
    throw new ExecutorError('INVALID_DOCUMENT', 'A document to insert must be an object.');
  checkPlainData(value, 0);
}

export function assertSafeInsertDocuments(
  value: unknown,
): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ExecutorError(
      'INVALID_DOCUMENT',
      '`insertMany` expects a non-empty array of documents.',
    );
  }
  value.forEach(assertSafeInsertDocument);
}

export function visibleFilter(
  filter: Record<string, unknown>,
  tombstones: ReadonlyMap<string, unknown>,
): Record<string, unknown> {
  if (tombstones.size === 0) return filter;
  const hiddenIds = Array.from(tombstones.values());
  return Object.assign(Object.create(null) as Record<string, unknown>, {
    $and: [filter, { _id: { $nin: hiddenIds } }],
  });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function checkQueryDocument(value: Record<string, unknown>, depth: number): void {
  checkDepth(depth);
  for (const [key, nested] of Object.entries(value)) {
    assertKeyAllowed(key);
    if (!key.startsWith('$')) {
      checkQueryValue(nested, depth + 1);
      continue;
    }
    if (BLOCKED_OPERATORS.has(key))
      throw new ExecutorError('UNSAFE_OPERATOR', 'MongoDB operator ' + key + ' is blocked.');
    if (key === '$text')
      throw new ExecutorError('UNSAFE_OPERATOR', 'Text search is not enabled for this collection.');
    if (!QUERY_OPERATORS.has(key))
      throw new ExecutorError('UNSAFE_OPERATOR', 'MongoDB operator ' + key + ' is not allowed.');
    if (key === '$expr') checkExpression(nested, depth + 1);
    else if (key === '$and' || key === '$or' || key === '$nor') {
      if (!Array.isArray(nested))
        throw new ExecutorError('INVALID_QUERY', key + ' expects an array of filters.');
      nested.forEach((item) => {
        if (!isRecord(item))
          throw new ExecutorError('INVALID_QUERY', key + ' expects objects in its array.');
        checkQueryDocument(item, depth + 1);
      });
    } else if (key === '$not' || key === '$elemMatch') {
      if (!isRecord(nested)) throw new ExecutorError('INVALID_QUERY', key + ' expects an object.');
      checkQueryDocument(nested, depth + 1);
    } else {
      checkQueryValue(nested, depth + 1);
    }
  }
}

function checkQueryValue(value: unknown, depth: number): void {
  checkDepth(depth);
  if (Array.isArray(value)) {
    value.forEach((item) => checkQueryValue(item, depth + 1));
    return;
  }
  if (!isRecord(value)) {
    assertSafeScalar(value);
    return;
  }
  const keys = Object.keys(value);
  if (keys.some((key) => key.startsWith('$'))) {
    checkQueryDocument(value, depth + 1);
  } else {
    checkPlainData(value, depth + 1);
  }
}

function checkExpression(value: unknown, depth: number): void {
  checkDepth(depth);
  if (Array.isArray(value)) {
    value.forEach((item) => checkExpression(item, depth + 1));
    return;
  }
  if (!isRecord(value)) {
    assertSafeScalar(value);
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    assertKeyAllowed(key);
    if (key.startsWith('$') && !EXPRESSION_OPERATORS.has(key)) {
      throw new ExecutorError(
        'UNSAFE_OPERATOR',
        'Aggregation expression ' + key + ' is not allowed.',
      );
    }
    checkExpression(nested, depth + 1);
  }
}

function checkUpdatePayload(value: unknown, depth: number, allowModifiers: boolean): void {
  checkDepth(depth);
  if (Array.isArray(value)) {
    value.forEach((item) => checkUpdatePayload(item, depth + 1, false));
    return;
  }
  if (!isRecord(value)) {
    assertSafeScalar(value);
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    assertKeyAllowed(key);
    if (key.startsWith('$')) {
      if (!allowModifiers || !UPDATE_MODIFIERS.has(key)) {
        throw new ExecutorError(
          'UNSAFE_OPERATOR',
          'Update modifier ' + key + ' is not allowed here.',
        );
      }
      checkUpdatePayload(nested, depth + 1, false);
    } else {
      checkUpdatePayload(nested, depth + 1, false);
    }
  }
}

function checkPlainData(value: unknown, depth: number): void {
  checkDepth(depth);
  if (Array.isArray(value)) {
    value.forEach((item) => checkPlainData(item, depth + 1));
    return;
  }
  if (!isRecord(value)) {
    assertSafeScalar(value);
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    assertKeyAllowed(key);
    if (key.startsWith('$'))
      throw new ExecutorError(
        'UNSAFE_OPERATOR',
        'Field key ' + key + ' is not allowed in stored data.',
      );
    checkPlainData(nested, depth + 1);
  }
}

function assertSafeScalar(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  if (value instanceof Date || value instanceof RegExp) return;
  if (typeof (value as { _bsontype?: unknown })._bsontype === 'string') return;
  throw new ExecutorError(
    'INVALID_VALUE',
    'This object type cannot be used in a query or document.',
  );
}

function assertKeyAllowed(key: string): void {
  if (BLOCKED_KEYS.has(key))
    throw new ExecutorError('UNSAFE_KEY', 'The key ' + key + ' is not allowed.');
}

function checkDepth(depth: number): void {
  if (depth > 50)
    throw new ExecutorError(
      'QUERY_TOO_DEEP',
      'MongoDB query documents cannot be nested more than 50 levels.',
    );
}
