import { parse } from 'acorn';
import { BSON } from 'mongodb';
import { preprocess } from '@crud-quest/executor';
import type { Challenge, ChallengeCheck } from '@crud-quest/content';
import type { ExecutionResult } from '@crud-quest/executor';

export interface GradeResult {
  passed: boolean;
  feedback: string;
  checks: Array<{ type: ChallengeCheck['type']; passed: boolean }>;
}

export interface CollectionSnapshots {
  actual: Readonly<Record<string, readonly unknown[]>>;
  expected: Readonly<Record<string, readonly unknown[]>>;
}

export function gradeChallenge(
  challenge: Challenge,
  source: string,
  actual: ExecutionResult,
  reference: ExecutionResult,
  snapshots: CollectionSnapshots = { actual: {}, expected: {} },
): GradeResult {
  const checked = challenge.checks.map((check) => ({
    type: check.type,
    passed: checkPasses(check, challenge.identityFields, source, actual, reference, snapshots),
  }));
  const passed = checked.every((check) => check.passed);
  if (passed) return { passed, feedback: challenge.outcome, checks: checked };
  if (actual.error) {
    return {
      passed,
      feedback:
        'Your query ran into a shell error. Read the message, make one small correction, and try again.',
      checks: checked,
    };
  }
  return {
    passed,
    feedback:
      challenge.mistakes[0]?.message ??
      'You’re close. Compare the result with the task and adjust your query.',
    checks: checked,
  };
}

function checkPasses(
  check: ChallengeCheck,
  identityFields: readonly string[],
  source: string,
  actual: ExecutionResult,
  reference: ExecutionResult,
  snapshots: CollectionSnapshots,
): boolean {
  switch (check.type) {
    case 'result': {
      if (actual.error) return false;
      const expectedIndex = check.outputIndex ?? reference.outputs.length - 1;
      const expected = reference.outputs[expectedIndex]?.value;
      const actualValue =
        check.outputIndex === undefined
          ? actual.outputs.at(-1)?.value
          : actual.outputs[check.outputIndex]?.value;
      if (expected === undefined || actualValue === undefined) return false;
      if (check.compare === 'firstBatch' && Array.isArray(expected) && Array.isArray(actualValue)) {
        return (
          actualValue.length >= expected.length &&
          same(actualValue.slice(0, expected.length), expected)
        );
      }
      return same(actualValue, expected);
    }
    case 'methodUsed':
      return includesMethod(source, check.method) === check.expected;
    case 'returnValue': {
      const lastValue = actual.lastValue;
      if (actual.error || !isRecord(lastValue)) return false;
      return Object.entries(check.fields).every(([key, expected]) =>
        same(lastValue[key], expected),
      );
    }
    case 'collectionState':
      return check.collections.every((name) => {
        const actualDocs = snapshots.actual[name];
        const expectedDocs = snapshots.expected[name];
        return (
          actualDocs !== undefined &&
          expectedDocs !== undefined &&
          same(
            normalizeCollection(actualDocs, identityFields),
            normalizeCollection(expectedDocs, identityFields),
          )
        );
      });
    case 'error':
      return actual.error?.code === check.code;
    case 'maxStatements': {
      const info = inspectSource(source);
      return info !== undefined && info.statementCount <= check.max;
    }
  }
}

function normalizeCollection(
  documents: readonly unknown[],
  identityFields: readonly string[],
): unknown[] {
  const normalized = documents.map((document) => {
    if (!isRecord(document)) return document;
    const copy = { ...document };
    // Inserted ObjectIds are generated independently for the learner and reference queries.
    delete copy._id;
    return copy;
  });
  const field = identityFields.find((candidate) =>
    normalized.every((document) => isRecord(document) && candidate in document),
  );
  return normalized.sort((left, right) => {
    if (!field || !isRecord(left) || !isRecord(right))
      return canonical(left).localeCompare(canonical(right));
    return canonical(left[field]).localeCompare(canonical(right[field]));
  });
}

function includesMethod(source: string, expected: string): boolean {
  const inspected = inspectSource(source);
  return inspected?.methods.has(expected) ?? false;
}

function inspectSource(
  source: string,
): { methods: Set<string>; statementCount: number } | undefined {
  try {
    const processed = preprocess(source);
    const program = parse(processed.source, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as AstNode;
    const methods = new Set<string>();
    const pending: AstNode[] = [program];
    while (pending.length) {
      const node = pending.pop()!;
      if (
        node.type === 'CallExpression' &&
        isRecord(node.callee) &&
        node.callee.type === 'MemberExpression'
      ) {
        const member = node.callee as unknown as AstNode;
        const property = member.property as AstNode;
        if (member.computed) {
          if (property.type === 'Literal') methods.add(String(property.value));
        } else if (typeof property.name === 'string') {
          methods.add(property.name);
        }
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) pending.push(...child.filter(isAstNode));
        else if (isAstNode(child)) pending.push(child);
      }
    }
    return {
      methods,
      statementCount:
        (Array.isArray(program.body) ? program.body.length : 0) + processed.commands.length,
    };
  } catch {
    return undefined;
  }
}

interface AstNode {
  type: string;
  body?: AstNode[];
  [key: string]: unknown;
}

function isAstNode(value: unknown): value is AstNode {
  return isRecord(value) && typeof value.type === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function same(left: unknown, right: unknown): boolean {
  return canonical(left) === canonical(right);
}

function canonical(value: unknown): string {
  const ejson = JSON.parse(BSON.EJSON.stringify(value, { relaxed: false })) as unknown;
  return JSON.stringify(sortKeys(ejson));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  const numericTypes = ['$numberInt', '$numberDouble'];
  const keys = Object.keys(value);
  if (keys.length === 1 && numericTypes.includes(keys[0]!)) {
    return { $number: Number(value[keys[0]!]) };
  }
  return Object.fromEntries(
    keys
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}
