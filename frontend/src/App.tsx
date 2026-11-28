import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG } from './config';
import { claudeGenerate, EngineStop, getClaudeSample, mockGenerate, serverAvailable, serverGenerate, serverModels } from './engine/engines';
import { runLocalTrial } from './engine/runner';
import { resolveRoles } from './engine/template';
import type { CaseFile, ModelCfg, RoleOverride, TrialEvent, Turn } from './types';
import { Courtroom } from './components/Courtroom';
import { CaseFilePanel, CaseWriter, CastPanel, EngineId, Transcript } from './components/Panels';

const PORTFOLIO = import.meta.env.VITE_PORTFOLIO_URL as string | undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SPEEDS = { '1×': 1, '2×': 2.2, 'Instant': 0 } as const;
type Speed = keyof typeof SPEEDS;

const PHASE_GROUPS = [
  { label: 'Call to order', steps: ['call', 'open_court'] },
  { label: 'Openings', steps: ['p_open', 'd_open'] },
  { label: "Plaintiff's case", steps: ['p_direct_q', 'p_direct_a', 'd_cross_q', 'd_cross_a'] },
  { label: "Defense case", steps: ['d_direct_q', 'd_direct_a', 'p_cross_q', 'p_cross_a'] },
  { label: 'Closings', steps: ['p_close', 'd_close'] },
  { label: 'Instructions', steps: ['instruct'] },
  { label: 'Verdict', steps: ['deliberate', 'judgment'] },
];

const ENGINE_LABEL: Record<EngineId, string> = { claude: 'Claude models (live)', server: 'Python server', demo: 'Scripted demo' };

export default function App() {
  const [cases, setCases] = useState<CaseFile[]>(CONFIG.cases);
  const [caseId, setCaseId] = useState(CONFIG.cases[0].id);
  const caseFile = cases.find((c) => c.id === caseId) || cases[0];
  const [overrides, setOverrides] = useState<Record<string, RoleOverride>>({});
  const [engines, setEngines] = useState<EngineId[]>(['demo']);
  const [engine, setEngine] = useState<EngineId>('demo');
  const [hostModels, setHostModels] = useState<Record<string, ModelCfg>>({});
  const roles = useMemo(() => {
    const rs = resolveRoles(CONFIG, caseFile, overrides);
    if (engine === 'server') for (const rid of Object.keys(rs)) if (!overrides[rid]?.model && hostModels[rid]) rs[rid].model = hostModels[rid];
    return rs;
  }, [caseFile, overrides, engine, hostModels]);
  const sampleRef = useRef<any>(null);

  const [status, setStatus] = useState<'idle' | 'running' | 'done'>('idle');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [stepId, setStepId] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const [verdict, setVerdict] = useState<string | null>(null);
  const [gavel, setGavel] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'case' | 'cast' | 'write'>('case');
  const [speed, setSpeed] = useState<Speed>('1×');
  const speedRef = useRef<Speed>(speed);
  speedRef.current = speed;

  // Detect which engines this page can use.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [sample, server] = await Promise.all([getClaudeSample(), serverAvailable()]);
      if (!alive) return;
      sampleRef.current = sample;
      if (server) serverModels().then((m) => alive && setHostModels(m)).catch(() => {});
      const list: EngineId[] = [...(sample ? ['claude' as const] : []), ...(server ? ['server' as const] : []), 'demo'];
      setEngines(list);
      setEngine(list[0]);
    })();
    return () => { alive = false; };
  }, []);

  // ---- event queue: paces turns that arrive whole with a typewriter reveal ----
  const runId = useRef(0);
  const queue = useRef<TrialEvent[]>([]);
  const pumping = useRef(false);
  const streamed = useRef(new Set<number>());
  const abortRef = useRef<AbortController | null>(null);

  const apply = useCallback(async (e: TrialEvent, id: number) => {
    if (id !== runId.current) return;
    switch (e.type) {
      case 'turn_start': {
        setSpeaker(e.speaker);
        setStepId(e.step);
        setLive('');
        if (e.speaker === 'judge' && (e.step === 'open_court' || e.step === 'judgment')) setGavel((g) => g + 1);
        break;
      }
      case 'delta':
        streamed.current.add(e.index);
        setLive(e.text);
        break;
      case 'turn': {
        if (!streamed.current.has(e.index) && SPEEDS[speedRef.current] > 0) {
          const words = e.text.split(/(\s+)/);
          for (let i = 0; i < words.length; i += 2) {
            if (id !== runId.current) return;
            setLive(words.slice(0, i + 1).join(''));
            await sleep(60 / SPEEDS[speedRef.current]);
          }
        }
        if (id !== runId.current) return;
        setTurns((t) => [...t, e]);
        if (e.fallback) setNotice((n) => n || `${e.name}'s model could not be reached (${e.error || 'unavailable'}), so a scripted line from the case file was used. Configure the model under Cast & models.`);
        setLive('');
        if (SPEEDS[speedRef.current] > 0) await sleep(500 / SPEEDS[speedRef.current]);
        break;
      }
      case 'verdict':
        setVerdict(e.verdict);
        break;
      case 'done':
        setStatus('done');
        setSpeaker(null);
        setStepId(null);
        break;
      case 'error':
        setNotice(e.message);
        break;
    }
  }, []);

  const emitFor = (id: number) => (e: TrialEvent) => {
    if (id !== runId.current) return;
    queue.current.push(e);
    if (pumping.current) return;
    pumping.current = true;
    (async () => {
      while (queue.current.length) await apply(queue.current.shift()!, id);
      pumping.current = false;
    })();
  };

  const reset = () => {
    runId.current += 1;
    abortRef.current?.abort();
    queue.current = [];
    pumping.current = false;
    streamed.current = new Set();
    setTurns([]); setSpeaker(null); setStepId(null); setLive(''); setVerdict(null); setNotice(null);
    setStatus('idle');
  };

  const start = async () => {
    reset();
    const id = runId.current;
    const ctl = new AbortController();
    abortRef.current = ctl;
    setStatus('running');
    const emit = emitFor(id);
    try {
      const generate = engine === 'server' ? serverGenerate(caseFile, caseFile.id.startsWith('custom-'), overrides)
        : engine === 'claude' && sampleRef.current ? claudeGenerate(sampleRef.current) : mockGenerate;
      const serverOverrides = engine === 'server'
        ? Object.fromEntries(Object.keys(CONFIG.roles).map((rid) => [rid, { ...overrides[rid], model: overrides[rid]?.model || hostModels[rid] }]))
        : overrides;
      await runLocalTrial({ cfg: CONFIG, caseFile, overrides: serverOverrides, generate, emit, signal: ctl.signal });
    } catch (err: any) {
      if (id !== runId.current || ctl.signal.aborted) return;
      if (err instanceof EngineStop) {
        const msg: Record<string, string> = {
          not_granted: 'Claude access was declined for this page, so the trial was stopped. Switch to the scripted demo, or reload and allow access.',
          rate_limited: 'Claude usage limit reached for now. The trial stopped; try again later or use the scripted demo.',
          sampling_disabled: 'Claude is not available for this account. Use the scripted demo instead.',
          session_expired: 'Your Claude session expired. Sign in again and restart the trial.',
        };
        setNotice(msg[err.code] || err.message);
      } else {
        setNotice(`The trial stopped: ${err?.message || err}`);
      }
      setStatus('done'); setSpeaker(null);
    }
  };

  const stop = () => { reset(); };

  const onStand = stepId ? CONFIG.procedure.find((s) => s.id === stepId)?.on_stand || null : null;
  const speakerRole = speaker ? roles[speaker] : null;
  const bubbleSpot = speaker ? (speaker.endsWith('witness') ? 'witness' : speaker) : null;
  const doneSteps = new Set(turns.map((t) => t.step));

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="-24 -24 48 48" width="34" height="34" aria-hidden="true">
            <circle r="22" fill="var(--brass)" /><circle r="18" fill="var(--seal)" />
            <path d="M0,-11 L0,11 M-8,11 L8,11 M-12,-6 L12,-6 M-12,-6 L-16,4 M-12,-6 L-8,4 M12,-6 L8,4 M12,-6 L16,4" stroke="var(--brass)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          </svg>
          <div>
            <h1>Harbor County Moot Court</h1>
            <p>{CONFIG.court.name} · {CONFIG.court.courtroom}
              {PORTFOLIO && <> · <a href={PORTFOLIO}>Back to portfolio</a></>}</p>
          </div>
        </div>
        <div className="controls">
          <label className="ctl">
            <span>Case</span>
            <select id="case-select" value={caseId} disabled={status === 'running'} onChange={(e) => { reset(); setCaseId(e.target.value); }}>
              {cases.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <label className="ctl">
            <span>Engine</span>
            <select id="engine-select" value={engine} disabled={status === 'running'} onChange={(e) => setEngine(e.target.value as EngineId)}>
              {engines.map((en) => <option key={en} value={en}>{ENGINE_LABEL[en]}</option>)}
            </select>
          </label>
          <div className="seg" role="group" aria-label="Playback speed">
            {(Object.keys(SPEEDS) as Speed[]).map((s) => (
              <button key={s} type="button" className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}</button>
            ))}
          </div>
          {status === 'running'
            ? <button type="button" className="danger" onClick={stop}>Stop trial</button>
            : <button type="button" className="primary" onClick={start}>{status === 'done' ? 'Retry the case' : 'Call the court to order'}</button>}
        </div>
      </header>

      <main className="layout">
        <section className="stage">
          <div className="case-strip">
            <span className="docket">No. {caseFile.docket}</span>
            <h2>{caseFile.title}</h2>
            <span className="kind">{caseFile.kind}</span>
          </div>
          <div className="scene-wrap">
            <Courtroom roles={roles} caseFile={caseFile} speaker={speaker} onStand={onStand} gavel={gavel}
              verdict={verdict} courtName={CONFIG.court.name} />
            {speakerRole && (
              <div className={`bubble spot-${bubbleSpot} side-${speakerRole.side}`} aria-live="polite">
                <div className="bubble-who"><b>{speakerRole.name}</b> · {speakerRole.title}</div>
                <div className="bubble-text">{live || <span className="thinking">{engine === 'claude' ? 'Thinking' : 'Rising to speak'}<i>.</i><i>.</i><i>.</i></span>}</div>
              </div>
            )}
          </div>
          <ol className="phases" aria-label="Trial progress">
            {PHASE_GROUPS.map((g) => {
              const done = g.steps.every((s) => doneSteps.has(s));
              const now = stepId && g.steps.includes(stepId);
              return <li key={g.label} className={now ? 'now' : done ? 'done' : ''}>{g.label}</li>;
            })}
          </ol>
          {notice && <p className="notice" role="status">{notice}</p>}

          <div className="tabs" role="tablist">
            {([['case', 'Case file'], ['cast', 'Cast & models'], ['write', 'Write a case']] as const).map(([k, l]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="tab-body">
            {tab === 'case' && <CaseFilePanel c={caseFile} />}
            {tab === 'cast' && (
              <CastPanel roles={roles} overrides={overrides} engine={engine} disabled={status === 'running'}
                onChange={(rid, ov) => setOverrides((o) => ({ ...o, [rid]: ov }))} />
            )}
            {tab === 'write' && (
              <CaseWriter disabled={status === 'running'} onSubmit={(c) => { reset(); setCases((cs) => [...cs, c]); setCaseId(c.id); setTab('case'); }} />
            )}
          </div>
        </section>

        <aside className="record">
          <div className="record-head">
            <h3>Reporter's transcript</h3>
            <span>{turns.length}/{CONFIG.procedure.length} entries</span>
          </div>
          <Transcript turns={turns} engine={engine} live={speakerRole && live ? { label: speakerRole.label, text: live } : null} />
          {verdict && (
            <div className="verdict-box">
              <span>Verdict</span>
              <b>{verdict}</b>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
