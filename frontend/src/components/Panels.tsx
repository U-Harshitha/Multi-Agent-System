import { useEffect, useRef, useState } from 'react';
import { CONFIG, systemOf } from '../config';
import { authoritiesFor } from '../engine/template';
import type { CaseFile, ModelCfg, Role, RoleOverride, Turn } from '../types';
import type { Analysis } from '../engine/engines';
import { Avatar } from './Character';
import { load, save } from '../storage';

export type EngineId = 'claude' | 'server' | 'demo';

const ROLE_ORDER = ['judge', 'plaintiff_counsel', 'defense_counsel', 'plaintiff_witness', 'defense_witness', 'jury', 'clerk'];
const PROVIDERS = ['groq', 'anthropic', 'openai', 'openai_compat', 'lmstudio', 'ollama', 'mock'];

export function modelLabel(m: ModelCfg | undefined, engine: EngineId) {
  if (!m) return '';
  if (engine === 'demo') return 'scripted';
  if (engine === 'claude') return CONFIG.model_tiers[m.tier || 'default']?.label.split(' ')[0] || m.tier || '';
  return m.provider === 'mock' ? 'mock' : `${m.provider} · ${m.model || 'default'}`;
}

export function Transcript({ turns, live, engine, thing = 'trial' }: { turns: Turn[]; live: { label: string; text: string; kind?: string } | null; engine: EngineId; thing?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [turns.length, live?.text]);
  if (!turns.length && !live) {
    return <p className="empty">The record is empty. Start the {thing} and the transcript will appear here, line by line.</p>;
  }
  const gutter = (t: { kind?: string; index?: number }) => (t.kind === 'question' ? 'Q.' : t.kind === 'answer' ? 'A.' : t.index != null ? String(t.index + 1).padStart(2, '0') : '··');
  return (
    <ol className="transcript" ref={ref} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {turns.map((t, i) => {
        const bad = (t.citations || []).filter((c) => !c.verified);
        const good = (t.citations || []).filter((c) => c.verified);
        return (
          <li key={t.index} className={`tr side-${t.side} kind-${t.kind}`}>
            {(i === 0 || turns[i - 1].phase !== t.phase) && <h4 className="tr-phase">{t.phase}</h4>}
            <div className="tr-line">
              <span className="tr-no">{gutter(t)}</span>
              <p>
                <b>{t.label}:</b> {t.text}
                {t.ruling && <span className={`chip ${t.ruling}`}>{t.ruling}</span>}
                <span className="tr-meta">
                  {modelLabel(t.model, engine)}
                  {t.fallback && <em title={t.error || ''}> · fallback line</em>}
                  {good.length > 0 && <span className="cite-ok"> · ✓ {[...new Set(good.map((c) => c.text))].join(', ')}</span>}
                  {bad.length > 0 && <span className="cite-bad"> · ⚠ unverified citation: {[...new Set(bad.map((c) => c.text))].join(', ')}</span>}
                </span>
              </p>
            </div>
          </li>
        );
      })}
      {live && live.text && (
        <li className="tr live">
          <div className="tr-line"><span className="tr-no">{gutter({ kind: live.kind })}</span><p><b>{live.label}:</b> {live.text}<span className="caret" /></p></div>
        </li>
      )}
    </ol>
  );
}

export function CaseFilePanel({ c, onDelete }: { c: CaseFile; onDelete?: () => void }) {
  const debate = c.system === 'debate';
  const auths = debate ? [] : authoritiesFor(c);
  return (
    <div className="casefile">
      <p className="docket">{c.docket} · {c.kind} · {systemOf(c).label}</p>
      {debate
        ? <p className="parties"><span className="p">{c.sides.plaintiff}</span> <i>for</i> · <span className="d">{c.sides.defendant}</span> <i>against</i></p>
        : <p className="parties"><span className="p">{c.plaintiff}</span> <i>v.</i> <span className="d">{c.defendant}</span></p>}
      <p>{c.summary}</p>
      <div className="cols">
        <section>
          <h4>{debate ? 'Facts both teams accept' : 'Undisputed facts'}</h4>
          <ul>{c.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
        <section>
          <h4>{debate ? 'Sources on the table' : 'Exhibits'}</h4>
          <ul>{c.evidence.map((f, i) => <li key={i}>{f}</li>)}</ul>
          <h4>{debate ? 'The panel decides on' : 'Standard of proof'}</h4>
          <p>{c.standard}</p>
        </section>
      </div>
      {!debate && (
        <details>
          <summary>Legal authorities on file ({auths.length}). The judge and counsel may cite only these.</summary>
          <ul className="auths">{auths.map((a) => <li key={a.id}><b>{a.cite}.</b> {a.text}</li>)}</ul>
        </details>
      )}
      <details>
        <summary>{debate ? "Team briefs (only that team's speakers see these)" : "Privileged files (only that side's agents see these)"}</summary>
        <div className="cols">
          <section className="priv p"><h4>{c.sides.plaintiff} {debate ? 'case' : 'theory'}</h4><p>{c.plaintiff_theory}</p>
            <h4>{c.plaintiff_witness.name}{debate ? "'s expertise" : "'s memory"}</h4><p>{c.plaintiff_witness.knowledge}</p></section>
          <section className="priv d"><h4>{c.sides.defendant} {debate ? 'case' : 'theory'}</h4><p>{c.defense_theory}</p>
            <h4>{c.defense_witness.name}{debate ? "'s expertise" : "'s memory"}</h4><p>{c.defense_witness.knowledge}</p></section>
        </div>
      </details>
      {onDelete && <p><button type="button" className="link" onClick={onDelete}>Delete this {debate ? 'motion' : 'case'}</button></p>}
    </div>
  );
}

export function CastPanel(props: {
  roles: Record<string, Role>; overrides: Record<string, RoleOverride>; engine: EngineId; disabled: boolean;
  onChange: (rid: string, ov: RoleOverride) => void; hasJury: boolean; locked?: boolean; debate?: boolean;
}) {
  const { roles, overrides, engine, disabled, onChange, hasJury, locked, debate } = props;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="cast">
      {engine === 'demo' && <p className="note">Scripted demo: lines come from the {debate ? 'motion brief' : 'case file'}, no model is called. Personas and models take effect with a live engine.</p>}
      {engine === 'server' && locked && <p className="note">Each role runs on its own hosted model, chosen by the server. You can change personas; the models are fixed on this public site.</p>}
      {ROLE_ORDER.map((rid) => {
        const r = roles[rid];
        if (!r || (rid === 'jury' && !hasJury)) return null;
        const ov = overrides[rid] || {};
        const presets = CONFIG.persona_sets[r.persona_set] || [];
        const model = ov.model || r.model;
        const set = (patch: RoleOverride) => onChange(rid, { ...ov, ...patch });
        return (
          <div key={rid} className={`cast-card side-${r.side}`}>
            <Avatar look={r.look} robe={rid === 'judge' && !r.look.bands && !debate} />
            <div className="cast-body">
              <div className="cast-head"><b>{r.name}</b><span>{r.title}</span></div>
              <div className="cast-controls">
                <label>
                  <span>Persona</span>
                  <select id={`persona-${rid}`} value={r.persona_id} disabled={disabled}
                    onChange={(e) => set({ persona_id: e.target.value, persona: undefined })}>
                    {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                {engine === 'claude' && (
                  <label>
                    <span>Model</span>
                    <select id={`tier-${rid}`} value={model.tier || 'default'} disabled={disabled}
                      onChange={(e) => set({ model: { ...model, tier: e.target.value as ModelCfg['tier'] } })}>
                      {Object.entries(CONFIG.model_tiers).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </label>
                )}
                {engine === 'server' && locked && (
                  <p className="small muted model-fixed">Model: {modelLabel(model, engine)}</p>
                )}
                {engine === 'server' && !locked && (
                  <>
                    <label>
                      <span>Provider</span>
                      <select id={`prov-${rid}`} value={model.provider} disabled={disabled}
                        onChange={(e) => set({ model: { ...model, provider: e.target.value } })}>
                        {PROVIDERS.map((p) => <option key={p}>{p}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Model id</span>
                      <input id={`model-${rid}`} value={model.model || ''} disabled={disabled} placeholder="e.g. defense-lora"
                        onChange={(e) => set({ model: { ...model, model: e.target.value } })} />
                    </label>
                  </>
                )}
                <button type="button" className="link" onClick={() => setOpen(open === rid ? null : rid)}>
                  {open === rid ? 'Hide persona text' : 'Edit persona text'}
                </button>
              </div>
              {open === rid && (
                <textarea id={`ptext-${rid}`} rows={3} maxLength={800} value={ov.persona ?? r.persona} disabled={disabled}
                  aria-label={`Persona text for ${r.name}`} onChange={(e) => set({ persona: e.target.value })} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const EMPTY_CASE = {
  title: '', system: 'india', kind: 'civil', plaintiff: '', defendant: '', summary: '', facts: '', evidence: '',
  ptheory: '', dtheory: '', pwName: '', pwRole: '', pwKnow: '', dwName: '', dwRole: '', dwKnow: '',
};
type Draft = typeof EMPTY_CASE;
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20);
const surname = (n: string) => (n.trim().split(/\s+/).pop() || 'WITNESS').toUpperCase().slice(0, 24);
const person = (name: string, role: string, know: string, debate: boolean) => ({
  name: name.trim(), label: debate ? surname(name) : `WITNESS ${surname(name)}`, role: role.trim(), knowledge: know.trim(), testimony: know.trim(),
  weakness: debate ? 'Your evidence does not settle every case.' : 'Nothing in particular.',
  weakness_q: debate ? 'your evidence does not settle every case?' : 'there are details you are not sure about?',
  admission: debate ? 'That is fair; my evidence does not settle every case.' : 'There are some details I am not completely sure about.',
  admitted: debate ? 'the evidence does not settle every case' : 'there are details the witness is not sure about',
});

function buildCase(f: Draft, mode: 'court' | 'debate'): CaseFile {
  const id = `custom-${Date.now()}`;
  if (mode === 'debate') {
    const title = f.title.trim();
    return {
      id, system: 'debate', title, docket: 'Your motion', kind: f.kind.trim() || 'Open motion',
      plaintiff: 'Proposition', defendant: 'Opposition', sides: { plaintiff: 'Proposition', defendant: 'Opposition' },
      verdicts: ['The motion carries', 'The motion falls'],
      standard: 'which team made the more persuasive case, weighing argument, evidence and rebuttal',
      summary: f.summary.trim(), facts: lines(f.facts), evidence: lines(f.evidence),
      plaintiff_theory: f.ptheory.trim(), defense_theory: f.dtheory.trim(), elements: '', next_step: 'The result is recorded in the minutes.',
      plaintiff_witness: person(f.pwName, f.pwRole, f.pwKnow, true), defense_witness: person(f.dwName, f.dwRole, f.dwKnow, true),
      authorities: [],
    };
  }
  const criminal = f.kind === 'criminal';
  const india = f.system === 'india';
  return {
    id, system: india ? 'india' : 'us', title: f.title.trim() || `${f.plaintiff.trim()} v. ${f.defendant.trim()}`,
    docket: india ? `${criminal ? 'S.C.' : 'O.S.'} No. ${Math.floor(Math.random() * 900) + 100} of 2026` : `2026-${criminal ? 'CR' : 'CV'}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
    kind: criminal ? 'Criminal' : 'Civil', plaintiff: f.plaintiff.trim(), defendant: f.defendant.trim(),
    sides: criminal ? { plaintiff: 'Prosecution', defendant: india ? 'Defence' : 'Defense' } : { plaintiff: 'Plaintiff', defendant: 'Defendant' },
    verdicts: india ? (criminal ? ['Accused convicted', 'Accused acquitted'] : ['Suit decreed', 'Suit dismissed'])
      : (criminal ? ['Guilty', 'Not Guilty'] : ['For the Plaintiff', 'For the Defendant']),
    standard: criminal ? (india ? 'proof beyond reasonable doubt' : 'proof beyond a reasonable doubt') : (india ? 'a preponderance of probabilities' : 'a preponderance of the evidence'),
    summary: f.summary.trim(), facts: lines(f.facts), evidence: lines(f.evidence),
    plaintiff_theory: f.ptheory.trim(), defense_theory: f.dtheory.trim(),
    elements: '', next_step: criminal ? 'Sentencing or discharge will follow as the verdict requires.' : 'Any damages will be addressed at a later hearing.',
    plaintiff_witness: person(f.pwName, f.pwRole, f.pwKnow, false), defense_witness: person(f.dwName, f.dwRole, f.dwKnow, false),
  };
}

export function CaseWriter({ onSubmit, disabled, mode }: { onSubmit: (c: CaseFile) => void; disabled: boolean; mode: 'court' | 'debate' }) {
  const draftKey = `draft-${mode}`;
  const [f, setF] = useState<Draft>(() => ({ ...EMPTY_CASE, ...(mode === 'debate' ? { kind: '' } : {}), ...load<Partial<Draft>>(draftKey, {}) }));
  useEffect(() => { save(draftKey, f); }, [f, draftKey]);
  const debate = mode === 'debate';
  const field = (k: keyof Draft, label: string, area = false, ph = '', max = area ? 3000 : 160) => (
    <label className={area ? 'wide' : ''}>
      <span>{label}</span>
      {area ? <textarea id={`cw-${k}`} rows={3} maxLength={max} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input id={`cw-${k}`} maxLength={max} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </label>
  );
  const ok = debate
    ? f.title.trim() && f.summary.trim() && f.ptheory.trim() && f.dtheory.trim() && f.pwName.trim() && f.dwName.trim()
    : f.plaintiff.trim() && f.defendant.trim() && f.summary.trim() && f.pwName.trim() && f.dwName.trim();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    onSubmit(buildCase(f, mode));
    setF({ ...EMPTY_CASE, ...(debate ? { kind: '' } : {}) });
  };
  if (debate) {
    return (
      <form className="writer" onSubmit={submit}>
        <p className="note">Pose your own motion. Each team's case and each expert's knowledge stays private to that team, as in a real debate. Fields marked * are required.</p>
        <div className="grid">
          {field('title', 'Motion *', false, 'This House would…', 200)}
          {field('kind', 'Topic', false, 'e.g. Technology · Ethics')}
          {field('summary', 'Background *', true, 'What the debate is about and why it matters')}
          {field('facts', 'Facts both teams accept (one per line)', true)}
          {field('evidence', 'Sources either team may use (one per line)', true, 'e.g. Source A: a survey of…')}
          {field('ptheory', 'Proposition case (private) *', true)}
          {field('dtheory', 'Opposition case (private) *', true)}
          {field('pwName', 'Proposition expert *', false, 'e.g. Dr. Asha Rao')}
          {field('pwRole', 'Who they are', false, 'e.g. a public-health researcher')}
          {field('pwKnow', 'What they know (private)', true)}
          {field('dwName', 'Opposition expert *')}
          {field('dwRole', 'Who they are')}
          {field('dwKnow', 'What they know (private)', true)}
        </div>
        <button className="primary" disabled={!ok || disabled}>Table this motion</button>
      </form>
    );
  }
  return (
    <form className="writer" onSubmit={submit}>
      <p className="note">Write your own dispute. Each side's theory and each witness's memory is private to that agent, as in a real trial. Fields marked * are required.</p>
      <div className="grid">
        {field('title', 'Case title', false, 'Optional: defaults to Plaintiff v. Defendant')}
        <label><span>Legal system</span>
          <select id="cw-system" value={f.system} onChange={(e) => setF({ ...f, system: e.target.value })}>
            <option value="india">India (bench trial)</option><option value="us">United States (jury trial)</option>
          </select>
        </label>
        <label><span>Type</span>
          <select id="cw-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="civil">Civil</option><option value="criminal">Criminal</option>
          </select>
        </label>
        {field('plaintiff', f.kind === 'criminal' ? 'Prosecuting authority *' : 'Plaintiff *', false, f.kind === 'criminal' ? 'The State' : 'Who is suing')}
        {field('defendant', 'Defendant *')}
        {field('summary', 'What happened *', true)}
        {field('facts', 'Undisputed facts (one per line)', true)}
        {field('evidence', 'Exhibits (one per line)', true)}
        {field('ptheory', 'Plaintiff/prosecution theory (private)', true)}
        {field('dtheory', 'Defense theory (private)', true)}
        {field('pwName', "Plaintiff's witness name *")}
        {field('pwRole', 'Who they are', false, 'e.g. the plaintiff, an eyewitness')}
        {field('pwKnow', 'What they remember (private)', true)}
        {field('dwName', 'Defense witness name *')}
        {field('dwRole', 'Who they are')}
        {field('dwKnow', 'What they remember (private)', true)}
      </div>
      <button className="primary" disabled={!ok || disabled}>File this case</button>
    </form>
  );
}

// ---------------------------------------------------------------- debrief

export function Debrief(props: {
  turns: Turn[]; verdict: string | null; caseFile: CaseFile; onClose: () => void;
  analysis: Analysis | null; analysing: boolean; onAnalyze: () => void; engine: EngineId;
}) {
  const { turns, verdict, caseFile, onClose, analysis, analysing, onAnalyze, engine } = props;
  const sys = systemOf(caseFile);
  const debate = caseFile.system === 'debate';
  const words = { plaintiff: 0, defendant: 0 };
  const qs = { plaintiff: 0, defendant: 0 };
  const obj = { plaintiff: { raised: 0, sustained: 0 }, defendant: { raised: 0, sustained: 0 } };
  turns.forEach((t, i) => {
    if (t.side === 'plaintiff' || t.side === 'defendant') {
      words[t.side] += t.text.split(/\s+/).length;
      if (t.kind === 'question') qs[t.side] += 1;
      if (t.kind === 'objection') {
        obj[t.side].raised += 1;
        if (turns[i + 1]?.ruling === 'sustained') obj[t.side].sustained += 1;
      }
    }
  });
  const total = words.plaintiff + words.defendant || 1;
  const cites = turns.flatMap((t) => [...new Map((t.citations || []).map((c) => [c.text, { ...c, who: t.label }])).values()]);
  const bad = cites.filter((c) => !c.verified);
  const badList = [...bad.reduce((m, c) => m.set(c.text, (m.get(c.text) || new Set<string>()).add(c.who)), new Map<string, Set<string>>())];
  const admissions = turns.filter((t) => t.kind === 'answer' && /cross/i.test(t.phase));
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);
  const fallbacks = turns.filter((t) => t.fallback).length;
  const sideName = (s: 'plaintiff' | 'defendant') => caseFile.sides[s];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="debrief-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">{debate ? 'Debate debrief' : 'Case debrief'} · {caseFile.docket}</p>
            <h3 id="debrief-title">{caseFile.title}</h3>
          </div>
          <button ref={closeRef} type="button" className="close" onClick={onClose} aria-label="Close debrief">×</button>
        </div>
        <div className="debrief-grid">
          <section className="db-verdict">
            <span className="eyebrow">{verdict ? sys.verdict_eyebrow : debate ? 'Debate in progress' : 'Trial in progress'}</span>
            <b>{verdict || `${turns.length} entries on the record`}</b>
          </section>
          <section>
            <h4>Floor time</h4>
            <div className="floor"><span className="p" style={{ width: `${(words.plaintiff / total) * 100}%` }} /><span className="d" style={{ width: `${(words.defendant / total) * 100}%` }} /></div>
            <p className="legend"><span className="p">{sideName('plaintiff')} {Math.round((words.plaintiff / total) * 100)}%</span><span className="d">{sideName('defendant')} {Math.round((words.defendant / total) * 100)}%</span></p>
          </section>
          <section>
            <h4>{debate ? 'Crossfire' : 'Examination'}</h4>
            <table className="mini"><tbody>
              <tr><th></th><th>{sideName('plaintiff')}</th><th>{sideName('defendant')}</th></tr>
              <tr><td>Questions asked</td><td>{qs.plaintiff}</td><td>{qs.defendant}</td></tr>
              {!debate && <tr><td>Objections raised</td><td>{obj.plaintiff.raised}</td><td>{obj.defendant.raised}</td></tr>}
              {!debate && <tr><td>Objections sustained</td><td>{obj.plaintiff.sustained}</td><td>{obj.defendant.sustained}</td></tr>}
            </tbody></table>
          </section>
          <section>
            {debate ? <>
              <h4>Record</h4>
              <p>{turns.length} entries · {turns.filter((t) => t.kind === 'speech' && t.side !== 'court').length} speeches</p>
            </> : <>
              <h4>Citations</h4>
              <p>{cites.length} cited · <span className="cite-ok">{cites.length - bad.length} verified</span>{bad.length > 0 && <> · <span className="cite-bad">{bad.length} unverified</span></>}</p>
              {badList.length > 0 && <ul className="small">{badList.slice(0, 8).map(([text, who]) => (
                <li key={text}>{text} <span className="muted">({[...who].join(', ')})</span></li>))}
                {badList.length > 8 && <li className="muted">and {badList.length - 8} more</li>}</ul>}
            </>}
            {fallbacks > 0 && <p className="small muted">{fallbacks} turns used scripted fallback lines.</p>}
          </section>
          <section className="wide">
            <h4>{debate ? 'Concessions in crossfire' : 'Admissions on cross-examination'}</h4>
            {admissions.length ? <ul className="small">{admissions.map((a) => <li key={a.index}><b>{a.name}:</b> {a.text}</li>)}</ul> : <p className="small muted">None yet.</p>}
          </section>
          <section className="wide">
            <h4>{debate ? "Coach's read" : "Consultant's read"}</h4>
            {(!analysis || analysis.error) && <button type="button" className="primary" disabled={analysing || engine === 'demo' || turns.length < 4} onClick={onAnalyze}>
              {analysing ? 'Reading the record…' : engine === 'demo' ? 'Needs a live engine' : analysis?.error ? 'Try again' : debate ? 'Analyse the debate' : 'Analyse the trial'}</button>}
            {analysis?.error && <p className="cite-bad">{analysis.error}</p>}
            {analysis && !analysis.error && (
              <div className="cols">
                <div><h5 className="p">{sideName('plaintiff')} at its best</h5><ul className="small">{(analysis.plaintiff_best || []).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                <div><h5 className="d">{sideName('defendant')} at its best</h5><ul className="small">{(analysis.defense_best || []).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                <p className="small"><b>Turning point.</b> {analysis.turning_point}</p>
                <p className="small"><b>Missed opportunity.</b> {analysis.missed_opportunity}</p>
                {analysis.stronger_side && <p className="small"><b>Stronger side:</b> {sideName(analysis.stronger_side === 'plaintiff' ? 'plaintiff' : 'defendant')} ({analysis.confidence ?? '?'}% confidence)</p>}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- strategy lab

export interface LabResult { persona: string; label: string; runs: number; wins: number; done: number }

export function StrategyLab(props: {
  caseFile: CaseFile; engine: EngineId; running: boolean; busy: boolean; results: LabResult[]; progress: string;
  personaSet: string; thing: string;
  onRun: (side: 'plaintiff' | 'defendant', personas: string[], runs: number) => void; onStop: () => void;
}) {
  const { caseFile, engine, running, busy, results, progress, onRun, onStop, personaSet, thing } = props;
  const presets = CONFIG.persona_sets[personaSet] || [];
  const [side, setSide] = useState<'plaintiff' | 'defendant'>('plaintiff');
  const [picked, setPicked] = useState<string[]>(presets.map((p) => p.id));
  useEffect(() => { setPicked(presets.map((p) => p.id)); }, [personaSet]); // eslint-disable-line react-hooks/exhaustive-deps
  const [runs, setRuns] = useState(1);
  const debate = thing === 'debate';
  const calls = picked.length * runs * (debate ? 22 : 40);
  return (
    <div className="lab">
      <p className="note">{debate
        ? 'Rehearse the same motion with different speaking styles for one team, everything else held constant, and see which style wins most often.'
        : 'Rehearse the same case with different advocacy styles for one side, everything else held constant, and see which style wins most often. Examinations are capped at two questions to keep runs short.'}</p>
      <div className="lab-controls">
        <label><span>Side to coach</span>
          <select id="lab-side" value={side} disabled={running} onChange={(e) => setSide(e.target.value as any)}>
            <option value="plaintiff">{caseFile.sides.plaintiff}</option><option value="defendant">{caseFile.sides.defendant}</option>
          </select>
        </label>
        <fieldset disabled={running}>
          <legend>Styles to test</legend>
          {presets.filter((p) => p.id).map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" id={`lab-${p.id}`} checked={picked.includes(p.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
              {p.label}
            </label>
          ))}
        </fieldset>
        <label><span>Runs per style</span>
          <select id="lab-runs" value={runs} disabled={running} onChange={(e) => setRuns(Number(e.target.value))}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {running
          ? <button type="button" className="danger" onClick={onStop}>Stop rehearsal</button>
          : <button type="button" className="primary" disabled={!picked.length || busy} onClick={() => onRun(side, picked, runs)}>Run {picked.length * runs} {thing}{picked.length * runs === 1 ? '' : 's'}</button>}
      </div>
      {engine !== 'demo' && <p className="small muted">About {calls} model calls in total. Runs use your {engine === 'claude' ? 'Claude' : 'server'} model quota.</p>}
      {engine === 'demo' && <p className="small muted">In the scripted demo, outcomes are simulated; switch to a live engine for real results.</p>}
      {progress && <p className="small">{progress}</p>}
      {results.length > 0 && (
        <table className="lab-table">
          <thead><tr><th>Style ({caseFile.sides[side]})</th><th>Runs</th><th>Wins</th><th>Win rate</th><th></th></tr></thead>
          <tbody>
            {[...results].sort((a, b) => b.wins / (b.done || 1) - a.wins / (a.done || 1)).map((r) => {
              const rate = r.done ? Math.round((r.wins / r.done) * 100) : 0;
              return (
                <tr key={r.persona}>
                  <td>{r.label}</td><td>{r.done}/{r.runs}</td><td>{r.wins}</td><td>{r.done ? `${rate}%` : '…'}</td>
                  <td className="bar-cell"><span className="bar" style={{ width: `${rate}%` }} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
