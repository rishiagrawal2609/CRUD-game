import { UUID } from 'mongodb';

interface BsonLike {
  _bsontype?: string;
  value?: number;
  pattern?: string;
  options?: string;
  sub_type?: number;
  toString(encoding?: string): string;
  toHexString?(): string;
  getHighBitsUnsigned?(): number;
  getLowBitsUnsigned?(): number;
}

const MAX_INLINE = 72;
const LF = String.fromCharCode(10);

export function formatShell(value: unknown): string {
  return formatValue(value, 0);
}

function formatValue(value: unknown, depth: number): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return quote(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint') return 'Long(' + quote(value.toString()) + ')';
  if (value instanceof Date) return 'ISODate(' + quote(value.toISOString()) + ')';
  if (value instanceof RegExp) return '/' + value.source + '/' + value.flags;
  if (depth > 40) return '[Object]';
  if (value instanceof UUID) return 'UUID(' + quote(value.toString()) + ')';

  const bson = value as BsonLike;
  switch (bson._bsontype) {
    case 'ObjectId':
      return 'ObjectId(' + quote(bson.toHexString?.() ?? bson.toString()) + ')';
    case 'Int32':
      return 'Int32(' + String(bson.value) + ')';
    case 'Double':
      return String(bson.value);
    case 'Long':
      return 'Long(' + quote(bson.toString()) + ')';
    case 'Decimal128':
      return 'Decimal128(' + quote(bson.toString()) + ')';
    case 'Timestamp':
      return (
        'Timestamp({ t: ' +
        String(bson.getHighBitsUnsigned?.()) +
        ', i: ' +
        String(bson.getLowBitsUnsigned?.()) +
        ' })'
      );
    case 'MinKey':
      return 'MinKey()';
    case 'MaxKey':
      return 'MaxKey()';
    case 'BSONRegExp':
      return '/' + (bson.pattern ?? '') + '/' + (bson.options ?? '');
    case 'Binary':
      return 'Binary(' + quote(bson.toString('base64')) + ', ' + String(bson.sub_type ?? 0) + ')';
  }

  if (Array.isArray(value)) return formatArray(value, depth);
  if (isRecord(value)) return formatObject(value, depth);
  return String(value);
}

function formatArray(values: unknown[], depth: number): string {
  if (values.length === 0) return '[]';
  const items = values.map((value) => formatValue(value, depth + 1));
  const inline = '[ ' + items.join(', ') + ' ]';
  if (inline.length <= MAX_INLINE && !inline.includes(LF)) return inline;

  const pad = ' '.repeat((depth + 1) * 2);
  const closePad = ' '.repeat(depth * 2);
  return '[' + LF + pad + items.join(',' + LF + pad) + LF + closePad + ']';
}

function formatObject(value: Record<string, unknown>, depth: number): string {
  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  const inlineParts = entries.map(
    ([key, nested]) => formatKey(key) + ': ' + formatValue(nested, depth + 1),
  );
  const inline = '{ ' + inlineParts.join(', ') + ' }';
  if (inline.length <= MAX_INLINE && !inline.includes(LF)) return inline;

  const pad = ' '.repeat((depth + 1) * 2);
  const closePad = ' '.repeat(depth * 2);
  const parts = entries.map(
    ([key, nested]) => pad + formatKey(key) + ': ' + formatValue(nested, depth + 1),
  );
  return '{' + LF + parts.join(',' + LF) + LF + closePad + '}';
}

function formatKey(key: string): string {
  const valid = new RegExp('^[A-Za-z_$][A-Za-z0-9_$]*$').test(key);
  return valid ? key : quote(key);
}

function quote(value: string): string {
  const slash = String.fromCharCode(92);
  let result = "'";
  for (const char of value) {
    if (char === "'") result += slash + "'";
    else if (char === slash) result += slash + slash;
    else if (char === LF) result += slash + 'n';
    else if (char === String.fromCharCode(13)) result += slash + 'r';
    else result += char;
  }
  return result + "'";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
