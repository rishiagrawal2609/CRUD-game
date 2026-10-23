import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';

type Mode = 'read' | 'write';

interface ShellOutput {
  kind: 'statement' | 'command' | 'clear';
  statement: number;
  text: string;
  value?: unknown;
}

interface RunResponse {
  mode: Mode;
  outputs: ShellOutput[];
  error?: { code: string; message: string; location?: { line: number; column: number } };
  stats: { ms: number; ops: number };
}

const STARTER_QUERY = 'db.books.findOne()';

function Mark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function Playground() {
  const [code, setCode] = useState(STARTER_QUERY);
  const [mode, setMode] = useState<Mode>('read');
  const [outputs, setOutputs] = useState<ShellOutput[]>([]);
  const [error, setError] = useState<RunResponse['error']>();
  const [duration, setDuration] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [serverReady, setServerReady] = useState<boolean>();

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/playground', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('The local server is not ready yet.');
        return (await response.json()) as { mode: Mode; hasCopy: boolean };
      })
      .then((state) => {
        setMode(state.mode);
        setServerReady(true);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setServerReady(false);
      });
    return () => controller.abort();
  }, []);

  const runQuery = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch('/api/playground/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const result = (await response.json()) as RunResponse | { error?: { message?: string } };
      if (!response.ok || !('outputs' in result)) {
        setError({
          code: 'REQUEST_ERROR',
          message: result.error?.message ?? 'The query could not be run.',
        });
        setServerReady(true);
        return;
      }
      setMode(result.mode);
      setServerReady(true);
      setError(result.error);
      setDuration(result.stats.ms);
      setOutputs((current) => {
        const next = result.outputs.some((output) => output.kind === 'clear') ? [] : current;
        const visible = result.outputs.filter((output) => output.kind !== 'clear');
        return [...next, ...visible].slice(-40);
      });
    } catch (cause) {
      setError({
        code: 'CONNECTION_ERROR',
        message: cause instanceof Error ? cause.message : 'The local server could not be reached.',
      });
      setServerReady(false);
    } finally {
      setBusy(false);
    }
  }, [busy, code]);

  const resetCopy = useCallback(async () => {
    if (busy || mode !== 'write') return;
    setBusy(true);
    try {
      const response = await fetch('/api/playground/reset', { method: 'POST' });
      const state = (await response.json()) as { mode?: Mode; error?: { message?: string } };
      if (!response.ok || !state.mode)
        throw new Error(state.error?.message ?? 'The copy could not be reset.');
      setMode(state.mode);
      setOutputs([]);
      setError(undefined);
      setDuration(undefined);
    } catch (cause) {
      setError({
        code: 'RESET_ERROR',
        message: cause instanceof Error ? cause.message : 'The copy could not be reset.',
      });
    } finally {
      setBusy(false);
    }
  }, [busy, mode]);

  function handleEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void runQuery();
    }
  }

  const lastOutput = outputs.at(-1);

  return (
    <main className="playground-page">
      <header className="playground-topbar">
        <a className="brand" href="/" aria-label="CRUD Quest home">
          <Mark />
          <span>CRUD Quest</span>
        </a>
        <span className="room-label">The reading room</span>
        <a className="leave-playground" href="/">
          Back to the collection
        </a>
      </header>

      <div className="playground-layout">
        <section className="query-bench" aria-labelledby="playground-title">
          <div className="bench-heading">
            <div>
              <p className="bench-path">
                Practice room <span aria-hidden="true">/</span> Playground
              </p>
              <h1 id="playground-title">Ask the collection.</h1>
              <p className="bench-intro">
                Write a MongoDB query and see what the library has to say.
              </p>
            </div>
            <div
              className={`mode-chip ${mode === 'read' ? 'mode-read' : 'mode-write'}`}
              aria-live="polite"
            >
              <span className="mode-indicator" aria-hidden="true" />
              {mode === 'read' ? 'Shared library · read-only' : 'Your copy · resettable'}
            </div>
          </div>

          {serverReady === false && (
            <div className="server-notice" role="status">
              <span className="notice-mark" aria-hidden="true">
                i
              </span>
              <span>
                <strong>The reading room is offline.</strong> Reconnect when it’s available.
              </span>
              <button type="button" onClick={() => window.location.reload()}>
                Reconnect
              </button>
            </div>
          )}

          <section className="editor-panel" aria-labelledby="editor-label">
            <div className="panel-bar">
              <label id="editor-label" htmlFor="query-editor">
                Query
              </label>
              <span>mongosh</span>
            </div>
            <textarea
              id="query-editor"
              className="query-editor"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onKeyDown={handleEditorKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              aria-describedby="editor-help"
            />
            <div className="editor-actions">
              <span id="editor-help" className="editor-help">
                <kbd>⌘</kbd>
                <span>/</span>
                <kbd>Ctrl</kbd>
                <kbd>↵</kbd> to run
              </span>
              <div className="editor-buttons">
                <button
                  className="reset-button"
                  type="button"
                  onClick={() => void resetCopy()}
                  disabled={busy || mode === 'read'}
                >
                  Reset copy
                </button>
                <button
                  className="run-button"
                  type="button"
                  onClick={() => void runQuery()}
                  disabled={busy || serverReady === false}
                >
                  {busy ? 'Running…' : 'Run query'}
                  <span aria-hidden="true">↵</span>
                </button>
              </div>
            </div>
          </section>

          <section className="shell-panel" aria-labelledby="shell-title">
            <div className="shell-bar">
              <h2 id="shell-title">Shell</h2>
              <span>
                <i aria-hidden="true" />
                {mode === 'read' ? 'library' : 'your copy'}
              </span>
            </div>
            <div
              className="shell-output"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {outputs.length === 0 ? (
                <p className="shell-empty">Run a query to see the results here.</p>
              ) : (
                outputs.map((output, index) => (
                  <div className="shell-result" key={`${output.statement}-${index}`}>
                    <span className="shell-prompt" aria-hidden="true">
                      {output.kind === 'command' ? '›' : 'library>'}
                    </span>
                    <pre>{output.text || ' '}</pre>
                  </div>
                ))
              )}
            </div>
            <div className="shell-footer">
              {error ? (
                <p className="query-error" role="alert">
                  <strong>{error.code}</strong> {error.message}
                  {error.location && (
                    <span>
                      {' '}
                      (line {error.location.line}, column {error.location.column})
                    </span>
                  )}
                </p>
              ) : (
                <p>{lastOutput ? 'Query finished.' : 'Results appear as they would in mongosh.'}</p>
              )}
              {duration !== undefined && <span>{duration} ms</span>}
            </div>
          </section>
        </section>

        <aside className="playground-rail" aria-label="Playground guide">
          <section className="rail-note">
            <p className="rail-label">Where you are</p>
            <h2>{mode === 'read' ? 'The shared shelves' : 'Your reading table'}</h2>
            <p>
              {mode === 'read'
                ? 'Look through the shared library. Nothing here can be changed.'
                : 'Your first write opened a private copy. Try changes freely, then reset it when you’re ready.'}
            </p>
            <div className="rail-boundary">
              <span className="boundary-lock" aria-hidden="true">
                {mode === 'read' ? '⌑' : '▤'}
              </span>
              <span>
                {mode === 'read'
                  ? 'The shared library is locked.'
                  : 'Your copy is separate from the library.'}
              </span>
            </div>
          </section>

          <section className="rail-example" aria-labelledby="example-title">
            <p className="rail-label">A small first question</p>
            <h2 id="example-title">Find a book</h2>
            <pre>
              <code>db.books.findOne()</code>
            </pre>
            <button type="button" onClick={() => setCode('db.books.findOne()')}>
              Use this query
            </button>
          </section>

          <a className="rail-home-link" href="/">
            Return to the learning paths <span aria-hidden="true">↗</span>
          </a>
        </aside>
      </div>
    </main>
  );
}

export default Playground;
