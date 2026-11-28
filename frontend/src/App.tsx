import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG, systemOf } from './config';
import {
  Analysis, analyzeTrial, claudeGenerate, EngineStop, getClaudeSample, mockGenerate, serverAvailable, serverGenerate, serverModels,
} from './engine/engines';
import { runLocalTrial } from './engine/runner';
import { render, resolveRoles } from './engine/template';
import { createVoice, gavelSound, VoiceEngine } from './engine/voice';
import type { CaseFile, ModelCfg, RoleOverride, TrialEvent, Turn, TurnKind } from './types';
import { Courtroom } from './components/Courtroom';
import { CaseFilePanel, CaseWriter, CastPanel, Debrief, EngineId, LabResult, StrategyLab, Transcript } from './components/Panels';

const PORTFOLIO = import.meta.env.VITE_PORTFOLIO_URL as string | undefined;
// Court pace is roughly real speaking speed; pauses between turns mimic the room.
const PACES = {
  'Court pace': { wps: 3.2, pause: 1400, read: 6 },
  Brisk: { wps: 14, pause: 350, read: 40 },
  Instant: { wps: 0, pause: 0, read: 0 },
} as const;
type Pace = keyof typeof PACES;
const ENGINE_LABEL: Record<EngineId, string> = { claude: 'Claude models (live)', server: 'Hosted models (server)', demo: 'Scripted demo' };
type Stamp = { text: string; kind: 'objection' | 'sustained' | 'overruled'; key: number } | null;

export default function App() {
  const [cases, setCases] = useState<CaseFile[]>(CONFIG.cases);
  const [caseId, setCaseId] = useState(CONFIG.cases[0].id);
  const caseFile = cases.find((c) => c.id === caseId) || cases[0];
  const system = systemOf(caseFile);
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
  const voiceRef = useRef<VoiceEngine | null>(null);

  const [status, setStatus] = useState<'idle' | 'running' | 'done'>('idle');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [speakKind, setSpeakKind] = useState<TurnKind>('speech');
  const [curPhase, setCurPhase] = useState<string | null>(null);
  const [onStand, setOnStand] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const [verdict, setVerdict] = useState<string | null>(null);
  const [gavel, setGavel] = useState(0);
  const [stamp, setStamp] = useState<Stamp>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'case' | 'cast' | 'lab' | 'write'>('case');
  const [pace, setPace] = useState<Pace>('Court pace');
  const [voiceOn, setVoiceOn] = useState(false);
  const [showDebrief, setShowDebrief] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const paceRef = useRef(pace); paceRef.current = pace;
  const voiceOnRef = useRef(voiceOn); voiceOnRef.current = voiceOn;
  const sysRef = useRef(system.id); sysRef.current = system.id;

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

  // ---------------- playback queue: pacing, voice and skip ----------------
  const runId = useRef(0);
  const queue = useRef<TrialEvent[]>([]);
  const pumping = useRef(false);
  const shownLive = useRef(new Set<number>());
  const pendingTurns = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const skipRef = useRef(0);
  const skipWaiters = useRef<(() => void)[]>([]);

  const skip = () => {
    skipRef.current += 1;
    voiceRef.current?.stop();
    skipWaiters.current.splice(0).forEach((f) => f());
  };
  const wait = (ms: number) => new Promise<void>((res) => {
    if (ms <= 0) return res();
    const t = setTimeout(() => { skipWaiters.current = skipWaiters.current.filter((f) => f !== done); res(); }, ms);
    const done = () => { clearTimeout(t); res(); };
    skipWaiters.current.push(done);
  });

  const apply = useCallback(async (e: TrialEvent, id: number) => {
    if (id !== runId.current) return;
    switch (e.type) {
      case 'turn_start':
        setSpeaker(e.speaker); setSpeakKind(e.kind); setCurPhase(e.phase); setOnStand(e.on_stand ?? null); setLive('');
        if (e.kind === 'objection') setStamp({ text: 'Objection!', kind: 'objection', key: Date.now() });
        if (e.speaker === 'judge' && e.kind === 'speech' && (e.step === 'open_court' || e.step === 'judgment')) {
          setGavel((g) => g + 1); if (voiceOnRef.current) gavelSound(e.step === 'judgment' ? 3 : 2);
        }
        break;
      case 'delta':
        if (queue.current.length === 0) { shownLive.current.add(e.index); setLive(e.text); }
        break;
      case 'turn': {
        const p = PACES[paceRef.current];
        const skipAt = skipRef.current;
        const skipped = () => skipRef.current !== skipAt;
        const words = e.text.split(/(\s+)/);
        const speech = voiceOnRef.current && voiceRef.current ? voiceRef.current.speak(e.text, e.speaker, sysRef.current) : null;
        if (!shownLive.current.has(e.index) && p.wps > 0) {
          for (let i = 0; i < words.length && !skipped(); i += 2) {
            if (id !== runId.current) return;
            setLive(words.slice(0, i + 1).join(''));
            await wait(1000 / (voiceOnRef.current ? 2.6 : p.wps));
          }
        }
        if (id !== runId.current) return;
        if (speech && !skipped()) await Promise.race([speech, new Promise<void>((r) => skipWaiters.current.push(r))]);
        setTurns((t) => [...t, e]);
        setLive('');
        if (e.fallback) setNotice((n) => n || `${e.name}'s model could not be reached (${e.error || 'unavailable'}), so a scripted line from the case file was used.`);
        if (e.kind === 'ruling') {
          setStamp({ text: e.ruling === 'sustained' ? 'Sustained' : 'Overruled', kind: e.ruling || 'overruled', key: Date.now() });
          setGavel((g) => g + 1); if (voiceOnRef.current) gavelSound(1);
        } else if (e.kind !== 'objection') setStamp(null);
        pendingTurns.current = Math.max(0, pendingTurns.current - 1);
        if (!skipped()) await wait(shownLive.current.has(e.index) && p.read ? Math.min(6000, (e.text.split(/\s+/).length / p.read) * 1000) : p.pause);
        break;
      }
      case 'verdict':
        setVerdict(e.verdict);
        if (voiceOnRef.current) gavelSound(3);
        break;
      case 'done':
        setStatus('done'); setSpeaker(null); setOnStand(null); setStamp(null);
        break;
      case 'error':
        setNotice(e.message);
        break;
    }
  }, []);

  const emitFor = (id: number) => (e: TrialEvent) => {
    if (id !== runId.current) return;
    if (e.type === 'turn') pendingTurns.current += 1;
    queue.current.push(e);
    if (pumping.current) return;
    pumping.current = true;
    (async () => {
      while (queue.current.length && id === runId.current) await apply(queue.current.shift()!, id);
      pumping.current = false;
    })();
  };
  // generation stays at most one turn ahead of what the viewer is watching
  const readyFor = (id: number) => async () => {
    while (id === runId.current && pendingTurns.current > 1) await new Promise((r) => setTimeout(r, 120));
  };

  const reset = () => {
    runId.current += 1;
    abortRef.current?.abort();
    voiceRef.current?.stop();
    skipWaiters.current.splice(0).forEach((f) => f());
    queue.current = []; pumping.current = false; shownLive.current = new Set(); pendingTurns.current = 0;
    setTurns([]); setSpeaker(null); setOnStand(null); setLive(''); setVerdict(null); setNotice(null); setStamp(null);
    setAnalysis(null); setStatus('idle');
  };

  const generatorFor = (eng: EngineId) => eng === 'server' ? serverGenerate(caseFile, caseFile.id.startsWith('custom-'), overrides)
    : eng === 'claude' && sampleRef.current ? claudeGenerate(sampleRef.current) : mockGenerate;
  const effectiveOverrides = (extra: Record<string, RoleOverride> = {}) => {
    const base: Record<string, RoleOverride> = {};
    for (const rid of Object.keys(CONFIG.roles)) {
      base[rid] = { ...overrides[rid], ...extra[rid] };
      if (engine === 'server' && !base[rid].model && hostModels[rid]) base[rid].model = hostModels[rid];
    }
    return base;
  };

  const stopMessage = (err: any) => {
    if (err instanceof EngineStop) {
      const msg: Record<string, string> = {
        not_granted: 'Claude access was declined for this page, so the trial stopped. Switch to the scripted demo, or reload and allow access.',
        rate_limited: 'Claude usage limit reached for now. The trial stopped; try again later or use the scripted demo.',
        sampling_disabled: 'Claude is not available for this account. Use the scripted demo instead.',
        session_expired: 'Your Claude session expired. Sign in again and restart the trial.',
      };
      return msg[err.code] || err.message;
    }
    return `The trial stopped: ${err?.message || err}`;
  };

  const start = async () => {
    reset();
    if (voiceOn && !voiceRef.current) voiceRef.current = await createVoice();
    const id = runId.current;
    const ctl = new AbortController();
    abortRef.current = ctl;
    setStatus('running');
    try {
      await runLocalTrial({ cfg: CONFIG, caseFile, overrides: effectiveOverrides(), generate: generatorFor(engine), emit: emitFor(id), signal: ctl.signal, ready: readyFor(id) });
    } catch (err: any) {
      if (id !== runId.current || ctl.signal.aborted) return;
      setNotice(stopMessage(err)); setStatus('done'); setSpeaker(null);
    }
  };

  const toggleVoice = async () => {
    if (!voiceOn && !voiceRef.current) voiceRef.current = await createVoice();
    if (voiceOn) voiceRef.current?.stop();
    if (!voiceOn && voiceRef.current?.kind === 'none') { setNotice('This browser cannot speak, so voices are unavailable.'); return; }
    setVoiceOn(!voiceOn);
  };

  // ---------------- strategy lab ----------------
  const [lab, setLab] = useState<{ running: boolean; results: LabResult[]; progress: string }>({ running: false, results: [], progress: '' });
  const labAbort = useRef<AbortController | null>(null);
  const runLab = async (side: 'plaintiff' | 'defendant', personas: string[], runs: number) => {
    const ctl = new AbortController();
    labAbort.current = ctl;
    const presets = CONFIG.persona_sets.counsel;
    const results: LabResult[] = personas.map((p) => ({ persona: p, label: presets.find((x) => x.id === p)?.label || p, runs, wins: 0, done: 0 }));
    setLab({ running: true, results: [...results], progress: '' });
    const rid = side === 'plaintiff' ? 'plaintiff_counsel' : 'defense_counsel';
    const winning = caseFile.verdicts[side === 'plaintiff' ? 0 : 1];
    let n = 0;
    try {
      for (let r = 0; r < runs; r++) {
        for (const res of results) {
          if (ctl.signal.aborted) return;
          n += 1;
          setLab((l) => ({ ...l, progress: `Trial ${n} of ${personas.length * runs}: ${res.label}…` }));
          const v = await runLocalTrial({
            cfg: CONFIG, caseFile, overrides: effectiveOverrides({ [rid]: { persona_id: res.persona, persona: undefined } }),
            generate: generatorFor(engine), emit: () => {}, signal: ctl.signal, maxRounds: 2,
          });
          if (ctl.signal.aborted) return;
          res.done += 1;
          if (v === winning) res.wins += 1;
          setLab((l) => ({ ...l, results: results.map((x) => ({ ...x })) }));
        }
      }
      setLab((l) => ({ ...l, progress: `Done: ${n} trials.` }));
    } catch (err) {
      setLab((l) => ({ ...l, progress: stopMessage(err) }));
    } finally {
      setLab((l) => ({ ...l, running: false }));
    }
  };

  const analyse = async () => {
    setAnalysing(true);
    setAnalysis(await analyzeTrial(engine, sampleRef.current, caseFile, caseFile.id.startsWith('custom-'), effectiveOverrides(),
      turns.map((t) => ({ label: t.label, text: t.text })), system.label));
    setAnalysing(false);
  };

  const speakerRole = speaker ? roles[speaker] : null;
  const bubbleSpot = speaker ? (speaker.endsWith('witness') ? 'witness' : speaker) : null;
  const phaseList = useMemo(() => {
    const ctx = { case: caseFile, sides: caseFile.sides };
    const out: string[] = [];
    for (const s of system.procedure) { const p = render(s.phase, ctx); if (out[out.length - 1] !== p) out.push(p); }
    return out;
  }, [caseFile, system]);
  const currentPhase = curPhase;
  const donePhases = new Set(turns.map((t) => t.phase));
  const busy = status === 'running' || lab.running;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="-24 -24 48 48" width="34" height="34" aria-hidden="true">
            <rect x="-22" y="-22" width="44" height="44" fill="var(--ink)" />
            <path d="M0,-12 L0,12 M-8,12 L8,12 M-13,-7 L13,-7 M-13,-7 L-17,3 M-13,-7 L-9,3 M13,-7 L9,3 M13,-7 L17,3" stroke="var(--bourbon)" strokeWidth="1.8" fill="none" strokeLinecap="square" />
          </svg>
          <div>
            <h1>Moot Court</h1>
            <p>{system.court.name} · {system.court.courtroom}
              {PORTFOLIO && <> · <a href={PORTFOLIO}>Back to portfolio</a></>}</p>
          </div>
        </div>
        <div className="controls">
          <label className="ctl">
            <span>Case</span>
            <select id="case-select" value={caseId} disabled={busy} onChange={(e) => { reset(); setCaseId(e.target.value); }}>
              {(['india', 'us'] as const).map((sid) => (
                <optgroup key={sid} label={CONFIG.systems[sid].label}>
                  {cases.filter((c) => (c.system || 'us') === sid).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="ctl">
            <span>Engine</span>
            <select id="engine-select" value={engine} disabled={busy} onChange={(e) => setEngine(e.target.value as EngineId)}>
              {engines.map((en) => <option key={en} value={en}>{ENGINE_LABEL[en]}</option>)}
            </select>
          </label>
          {status === 'running'
            ? <button type="button" className="danger" onClick={reset}>Stop trial</button>
            : <button type="button" className="primary" disabled={lab.running} onClick={start}>{status === 'done' ? 'Retry the case' : 'Call the court to order'}</button>}
        </div>
      </header>

      <main className="layout">
        <section className="stage">
          <div className="case-strip">
            <span className="docket">{caseFile.docket}</span>
            <h2>{caseFile.title}</h2>
            <span className="kind">{system.id === 'india' ? 'India' : 'US'} · {caseFile.kind}</span>
          </div>
          <div className="scene-wrap">
            <Courtroom roles={roles} caseFile={caseFile} speaker={speaker} onStand={onStand} gavel={gavel} verdict={verdict} system={system} />
            {stamp && <div key={stamp.key} className={`stamp ${stamp.kind}`} aria-live="assertive">{stamp.text}</div>}
            {speakerRole && (
              <div className={`bubble spot-${bubbleSpot} side-${speakerRole.side} kind-${speakKind}`} aria-live="polite">
                <div className="bubble-who"><b>{speakerRole.name}</b> · {speakerRole.title}</div>
                <div className="bubble-text">{live || <span className="thinking">{engine === 'demo' ? 'Rising to speak' : 'Thinking'}<i>.</i><i>.</i><i>.</i></span>}</div>
              </div>
            )}
          </div>
          <div className="playbar">
            <div className="seg" role="group" aria-label="Pace">
              {(Object.keys(PACES) as Pace[]).map((s) => (
                <button key={s} type="button" className={pace === s ? 'on' : ''} onClick={() => setPace(s)}>{s}</button>
              ))}
            </div>
            <button type="button" className={voiceOn ? 'toggle on' : 'toggle'} aria-pressed={voiceOn} onClick={toggleVoice}>
              {voiceOn ? 'Voices on' : 'Voices off'}
            </button>
            <button type="button" className="skip" disabled={status !== 'running'} onClick={skip}>Skip to next line ›</button>
          </div>
          <ol className="phases" aria-label="Trial progress">
            {phaseList.map((p) => (
              <li key={p} className={currentPhase === p && status === 'running' ? 'now' : donePhases.has(p) ? 'done' : ''}>{p}</li>
            ))}
          </ol>
          {notice && <p className="notice" role="status">{notice}</p>}

          <div className="tabs" role="tablist">
            {([['case', 'Case file'], ['cast', 'Cast & models'], ['lab', 'Strategy lab'], ['write', 'Write a case']] as const).map(([k, l]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="tab-body">
            {tab === 'case' && <CaseFilePanel c={caseFile} />}
            {tab === 'cast' && (
              <CastPanel roles={roles} overrides={overrides} engine={engine} disabled={busy} hasJury={system.has_jury}
                onChange={(rid, ov) => setOverrides((o) => ({ ...o, [rid]: ov }))} />
            )}
            {tab === 'lab' && (
              <StrategyLab caseFile={caseFile} engine={engine} running={lab.running} busy={status === 'running'} results={lab.results}
                progress={lab.progress} onRun={runLab} onStop={() => { labAbort.current?.abort(); setLab((l) => ({ ...l, running: false, progress: 'Stopped.' })); }} />
            )}
            {tab === 'write' && (
              <CaseWriter disabled={busy} onSubmit={(c) => { reset(); setCases((cs) => [...cs, c]); setCaseId(c.id); setTab('case'); }} />
            )}
          </div>
        </section>

        <aside className="record">
          <div className="record-head">
            <h3>Reporter's transcript</h3>
            <button type="button" className="debrief-btn" disabled={!turns.length} onClick={() => setShowDebrief(true)}>Case debrief</button>
          </div>
          <Transcript turns={turns} engine={engine} live={speakerRole && live ? { label: speakerRole.label, text: live, kind: speakKind } : null} />
          {verdict && (
            <div className="verdict-box">
              <span>{system.verdict_eyebrow}</span>
              <b>{verdict}</b>
            </div>
          )}
        </aside>
      </main>
      {showDebrief && (
        <Debrief turns={turns} verdict={verdict} caseFile={caseFile} onClose={() => setShowDebrief(false)}
          analysis={analysis} analysing={analysing} onAnalyze={analyse} engine={engine} />
      )}
    </div>
  );
}
