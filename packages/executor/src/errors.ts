export interface SourceLocation {
  line: number;
  column: number;
}

export class ExecutorError extends Error {
  readonly code: string;
  readonly location?: SourceLocation;

  constructor(code: string, message: string, location?: SourceLocation) {
    super(message);
    this.name = 'ExecutorError';
    this.code = code;
    this.location = location;
  }
}

export function errorLocation(node: {
  loc?: { start?: { line?: number; column?: number } };
}): SourceLocation | undefined {
  const start = node.loc?.start;
  if (typeof start?.line !== 'number' || typeof start.column !== 'number') return undefined;
  return { line: start.line, column: start.column + 1 };
}

export function syntaxMessage(error: unknown): { message: string; location?: SourceLocation } {
  if (!(error instanceof Error)) return { message: 'Could not parse this query.' };
  const candidate = error as Error & { loc?: { line?: number; column?: number } };
  const loc = candidate.loc;
  return {
    message: candidate.message.replace(/ \(\d+:\d+\)$/, ''),
    location:
      typeof loc?.line === 'number' && typeof loc.column === 'number'
        ? { line: loc.line, column: loc.column + 1 }
        : undefined,
  };
}
