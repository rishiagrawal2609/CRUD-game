export type ShellCommand =
  | { kind: 'showCollections'; line: number }
  | { kind: 'showDatabases'; line: number }
  | { kind: 'useDatabase'; database: string; line: number }
  | { kind: 'iterate'; line: number }
  | { kind: 'clear'; line: number };

export interface PreprocessedSource {
  source: string;
  commands: ShellCommand[];
}

type LexState = 'code' | 'single' | 'double' | 'template' | 'block-comment';

/** Extracts only whole-line mongosh shell commands, leaving JS line/column locations intact. */
export function preprocess(source: string): PreprocessedSource {
  const lines = source.split('\n');
  const commands: ShellCommand[] = [];
  let state: LexState = 'code';
  let escaped = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const trimmed = line.trim();
    if (state === 'code') {
      const command = parseCommand(trimmed, index + 1);
      if (command) {
        commands.push(command);
        lines[index] = line.replace(/[^\t]/g, ' ');
        continue;
      }
    }
    ({ state, escaped } = advanceLexState(line, state, escaped));
  }

  return { source: lines.join('\n'), commands };
}

function parseCommand(line: string, lineNumber: number): ShellCommand | undefined {
  if (line === 'show collections') return { kind: 'showCollections', line: lineNumber };
  if (line === 'show dbs') return { kind: 'showDatabases', line: lineNumber };
  if (line === 'it') return { kind: 'iterate', line: lineNumber };
  if (line === 'cls') return { kind: 'clear', line: lineNumber };
  const use = /^use\s+([a-zA-Z0-9_.-]+)$/.exec(line);
  if (use) return { kind: 'useDatabase', database: use[1]!, line: lineNumber };
  return undefined;
}

function advanceLexState(
  line: string,
  initial: LexState,
  wasEscaped: boolean,
): { state: LexState; escaped: boolean } {
  let state = initial;
  let escaped = wasEscaped;
  for (let index = 0; index < line.length; index++) {
    const char = line[index]!;
    const next = line[index + 1];
    if (state === 'block-comment') {
      if (char === '*' && next === '/') {
        state = 'code';
        index++;
      }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (
        (state === 'single' && char === "'") ||
        (state === 'double' && char === '"') ||
        (state === 'template' && char === '`')
      ) {
        state = 'code';
      }
      continue;
    }
    if (char === '/' && next === '/') break;
    if (char === '/' && next === '*') {
      state = 'block-comment';
      index++;
      continue;
    }
    if (char === "'") state = 'single';
    else if (char === '"') state = 'double';
    else if (char === '`') state = 'template';
  }
  if (state === 'single' || state === 'double') {
    if (!escaped) state = 'code';
    else escaped = false;
  } else {
    escaped = false;
  }
  return { state, escaped };
}
