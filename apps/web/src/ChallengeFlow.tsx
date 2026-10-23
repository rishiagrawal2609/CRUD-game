import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';

type Track = 'beginner' | 'sql';
type ShellOutput = { kind: 'statement' | 'command' | 'clear'; statement: number; text: string };
type Challenge = {
  id: string;
  mode: 'read' | 'write';
  title: string;
  objective: string;
  story: string;
  task: string;
  sqlEquivalent?: string;
  starter: string;
  providedData?: Array<Record<string, unknown>>;
  hints: [string, string, string];
  concept: { title: string; body: string };
  outcome: string;
};
type QueryResponse = {
  outputs: ShellOutput[];
  error?: { code: string; message: string };
  passed?: boolean;
  feedback?: string;
  stats: { ms: number; ops: number };
};

function Mark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function displayFieldValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (value === null || value === undefined) return '';
  return String(value);
}

function ChallengeFlow() {
  const params = new URLSearchParams(window.location.search);
  const initialTrack = params.get('track');
  const [track, setTrack] = useState<Track | undefined>(
    initialTrack === 'sql' || initialTrack === 'beginner' ? initialTrack : undefined,
  );
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [index, setIndex] = useState(0);
  const [code, setCode] = useState('');
  const [outputs, setOutputs] = useState<ShellOutput[]>([]);
  const [error, setError] = useState<QueryResponse['error']>();
  const [feedback, setFeedback] = useState<string>();
  const [passed, setPassed] = useState(false);
  const [hint, setHint] = useState(0);
  const [duration, setDuration] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<'loading' | 'ready' | 'offline'>('loading');

  const challenge = challenges[index];

  useEffect(() => {
    if (!track) return;
    const controller = new AbortController();
    setConnection('loading');
    fetch(`/api/challenges?track=${track}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load this learning path.');
        return (await response.json()) as { challenges: Challenge[] };
      })
      .then((data) => {
        setChallenges(data.challenges);
        setIndex(0);
        setConnection('ready');
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setConnection('offline');
      });
    return () => controller.abort();
  }, [track]);

  useEffect(() => {
    if (!challenge) return;
    setCode(challenge.starter);
    setOutputs([]);
    setError(undefined);
    setFeedback(undefined);
    setPassed(false);
    setHint(0);
    setDuration(undefined);
  }, [challenge]);

  const execute = useCallback(
    async (submit: boolean) => {
      if (!challenge || busy) return;
      setBusy(true);
      setError(undefined);
      setFeedback(undefined);
      try {
        const response = await fetch(
          `/api/challenges/${challenge.id}/${submit ? 'submit' : 'run'}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code }),
          },
        );
        const result = (await response.json()) as
          QueryResponse | { error?: { code?: string; message?: string } };
        if (!response.ok || !('outputs' in result)) {
          setError({
            code: result.error?.code ?? 'REQUEST_ERROR',
            message: result.error?.message ?? 'The query could not be run.',
          });
          if (response.status >= 500) setConnection('offline');
          return;
        }
        setConnection('ready');
        setOutputs(result.outputs);
        setError(result.error);
        setDuration(result.stats.ms);
        if (submit) {
          setPassed(result.passed === true);
          setFeedback(result.feedback);
        }
      } catch (cause) {
        setConnection('offline');
        setError({
          code: 'CONNECTION_ERROR',
          message:
            cause instanceof Error ? cause.message : 'The reading room could not be reached.',
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, challenge, code],
  );

  const resetChallenge = useCallback(async () => {
    if (!challenge || challenge.mode !== 'write' || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/challenges/${challenge.id}/reset`, { method: 'POST' });
      const result = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(result.error?.message ?? 'Your copy could not be reset.');
      setCode(challenge.starter);
      setOutputs([]);
      setError(undefined);
      setFeedback(undefined);
      setPassed(false);
      setDuration(undefined);
      setConnection('ready');
    } catch (cause) {
      setError({
        code: 'RESET_ERROR',
        message: cause instanceof Error ? cause.message : 'Your copy could not be reset.',
      });
    } finally {
      setBusy(false);
    }
  }, [busy, challenge]);

  function onEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void execute(false);
    }
  }

  function chooseTrack(value: Track) {
    setTrack(value);
    window.history.replaceState(null, '', `/learn?track=${value}`);
  }

  const done = Boolean(challenge && passed && index === challenges.length - 1);

  return (
    <main className="playground-page challenge-page">
      <header className="playground-topbar">
        <a className="brand" href="/" aria-label="CRUD Quest home">
          <Mark />
          <span>CRUD Quest</span>
        </a>
        <span className="room-label">The learning paths</span>
        <a className="leave-playground" href="/">
          Back to the collection
        </a>
      </header>

      {!track ? (
        <section className="track-picker">
          <p className="bench-path">Choose your starting point</p>
          <h1>How do you want to learn?</h1>
          <p>Both paths teach the same MongoDB foundations. Pick the one that feels familiar.</p>
          <div className="track-picker-options">
            <button type="button" onClick={() => chooseTrack('beginner')}>
              <span aria-hidden="true">✳</span>
              <strong>Absolute beginner</strong>
              <small>Start with documents, collections, and your first queries.</small>
            </button>
            <button type="button" onClick={() => chooseTrack('sql')}>
              <span aria-hidden="true">⇄</span>
              <strong>Coming from SQL</strong>
              <small>Translate familiar SQL ideas into MongoDB queries.</small>
            </button>
          </div>
        </section>
      ) : (
        <div className="challenge-layout">
          <section className="challenge-main" aria-labelledby="challenge-title">
            <div className="challenge-progress-row">
              <a
                href="/learn"
                className="challenge-track-link"
                onClick={(event) => {
                  event.preventDefault();
                  setTrack(undefined);
                  window.history.replaceState(null, '', '/learn');
                }}
              >
                {track === 'beginner' ? 'Absolute beginner' : 'Coming from SQL'}{' '}
                <span aria-hidden="true">↗</span>
              </a>
              <span>
                FOUNDATIONS · {String(Math.min(index + 1, challenges.length)).padStart(2, '0')} /{' '}
                {String(challenges.length || 0).padStart(2, '0')}
              </span>
            </div>
            {connection === 'offline' && (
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
            {!challenge ? (
              <section className="challenge-loading" aria-live="polite">
                {connection === 'loading'
                  ? 'Opening the reading room…'
                  : 'This learning path could not be loaded.'}
              </section>
            ) : (
              <>
                <div className="challenge-heading">
                  <p className="bench-path">
                    Level 1 <span aria-hidden="true">/</span> Challenge{' '}
                    {String(index + 1).padStart(2, '0')}
                  </p>
                  <h1 id="challenge-title">{challenge.title}</h1>
                  <p>{challenge.objective}</p>
                  <span className="challenge-mode-label">
                    {challenge.mode === 'read'
                      ? 'Shared library · read-only'
                      : 'Private copy · reset for a fresh start'}
                  </span>
                </div>
                <section className="challenge-prompt">
                  <p>{challenge.story}</p>
                  <div>
                    <span>YOUR TASK</span>
                    <p>{challenge.task}</p>
                  </div>
                  {challenge.providedData && (
                    <section className="provided-data" aria-label="Book details for this challenge">
                      <p className="provided-data-label">BOOK DETAILS</p>
                      <div className="provided-data-grid">
                        {challenge.providedData.map((document, documentIndex) => (
                          <article
                            className="provided-book"
                            key={String(document.isbn ?? documentIndex)}
                          >
                            <h2>
                              {displayFieldValue(document.title) || `Book ${documentIndex + 1}`}
                            </h2>
                            <dl>
                              {Object.entries(document)
                                .filter(([field]) => field !== 'title')
                                .map(([field, value]) => (
                                  <div key={field}>
                                    <dt>{field}</dt>
                                    <dd>{displayFieldValue(value)}</dd>
                                  </div>
                                ))}
                            </dl>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                  {track === 'sql' && challenge.sqlEquivalent && (
                    <pre className="sql-equivalent">{challenge.sqlEquivalent}</pre>
                  )}
                </section>
                <section className="editor-panel challenge-editor" aria-labelledby="editor-label">
                  <div className="panel-bar">
                    <label id="editor-label" htmlFor="challenge-editor">
                      Your query
                    </label>
                    <span>mongosh</span>
                  </div>
                  <textarea
                    id="challenge-editor"
                    className="query-editor"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    onKeyDown={onEditorKeyDown}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    aria-describedby="challenge-editor-help"
                  />
                  <div className="editor-actions">
                    <span id="challenge-editor-help" className="editor-help">
                      <kbd>⌘</kbd>
                      <span>/</span>
                      <kbd>Ctrl</kbd>
                      <kbd>↵</kbd> to run
                    </span>
                    <div className="editor-buttons">
                      <button
                        className="reset-button"
                        type="button"
                        onClick={() =>
                          challenge.mode === 'write'
                            ? void resetChallenge()
                            : setCode(challenge.starter)
                        }
                        disabled={busy}
                      >
                        {challenge.mode === 'write' ? 'Reset copy' : 'Start over'}
                      </button>
                      <button
                        className="run-button"
                        type="button"
                        onClick={() => void execute(false)}
                        disabled={busy || connection !== 'ready'}
                      >
                        {busy ? 'Running…' : 'Run'}
                        <span aria-hidden="true">↵</span>
                      </button>
                      <button
                        className="submit-button"
                        type="button"
                        onClick={() => void execute(true)}
                        disabled={busy || connection !== 'ready'}
                      >
                        {busy ? 'Checking…' : 'Check answer'}
                        <span aria-hidden="true">✓</span>
                      </button>
                    </div>
                  </div>
                </section>
                {feedback && (
                  <div className={`grade-feedback${passed ? ' grade-passed' : ''}`} role="status">
                    <span aria-hidden="true">{passed ? '✓' : '↗'}</span>
                    <div>
                      <strong>{passed ? 'That’s it.' : 'Keep going.'}</strong>
                      <p>{feedback}</p>
                      {passed && (
                        <button
                          type="button"
                          onClick={() =>
                            setIndex((current) => Math.min(current + 1, challenges.length - 1))
                          }
                          disabled={done}
                        >
                          {done ? 'Path complete' : 'Next challenge'}{' '}
                          <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <section className="shell-panel" aria-labelledby="shell-title">
                  <div className="shell-bar">
                    <h2 id="shell-title">Shell</h2>
                    <span>
                      <i aria-hidden="true" />
                      {challenge.mode === 'read'
                        ? 'shared library · read-only'
                        : 'your private copy'}
                    </span>
                  </div>
                  <div
                    className="shell-output"
                    role="log"
                    aria-live="polite"
                    aria-relevant="additions text"
                  >
                    {outputs.length === 0 ? (
                      <p className="shell-empty">Run your query to see the result.</p>
                    ) : (
                      outputs.map((output, outputIndex) => (
                        <div className="shell-result" key={`${output.statement}-${outputIndex}`}>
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
                      </p>
                    ) : (
                      <p>
                        {outputs.length
                          ? 'Query finished.'
                          : 'Results appear as they would in mongosh.'}
                      </p>
                    )}
                    {duration !== undefined && <span>{duration} ms</span>}
                  </div>
                </section>
              </>
            )}
          </section>
          <aside className="challenge-rail" aria-label="Challenge guide">
            {challenge && (
              <>
                <section className="rail-note">
                  <p className="rail-label">A small idea</p>
                  <h2>{challenge.concept.title}</h2>
                  <p>{challenge.concept.body}</p>
                  <div className="rail-boundary">
                    <span className="boundary-lock" aria-hidden="true">
                      ⌑
                    </span>
                    <span>
                      {challenge.mode === 'read'
                        ? 'Every query here reads the shared library.'
                        : 'Changes stay in this copy; the next lesson starts fresh.'}
                    </span>
                  </div>
                </section>
                <section className="challenge-hints">
                  <div>
                    <p className="rail-label">Need a hand?</p>
                    <span>{Math.min(hint, 3)} / 3 hints</span>
                  </div>
                  {hint === 0 ? (
                    <button type="button" onClick={() => setHint(1)}>
                      Show a hint
                    </button>
                  ) : (
                    <>
                      <p>{challenge.hints[hint - 1]}</p>
                      {hint < 3 && (
                        <button
                          type="button"
                          onClick={() => setHint((current) => Math.min(current + 1, 3))}
                        >
                          Another hint
                        </button>
                      )}
                    </>
                  )}
                </section>
              </>
            )}
            <a className="rail-home-link" href="/playground">
              Open the free playground <span aria-hidden="true">↗</span>
            </a>
          </aside>
        </div>
      )}
    </main>
  );
}

export default ChallengeFlow;
