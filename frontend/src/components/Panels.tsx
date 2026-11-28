import { useEffect, useRef, useState } from 'react';
import { CONFIG } from '../config';
import type { CaseFile, ModelCfg, Role, RoleOverride, Turn } from '../types';
import { Avatar } from './Character';

export type EngineId = 'claude' | 'server' | 'demo';

const ROLE_ORDER = ['judge', 'plaintiff_counsel', 'defense_counsel', 'plaintiff_witness', 'defense_witness', 'jury', 'clerk'];
const PROVIDERS = ['groq', 'anthropic', 'openai', 'openai_compat', 'lmstudio', 'ollama', 'mock'];

export function modelLabel(m: ModelCfg | undefined, engine: EngineId) {
  if (!m) return '';
  if (engine === 'demo') return 'scripted';
  if (engine === 'claude') return CONFIG.model_tiers[m.tier || 'default']?.label.split(' ')[0] || m.tier || '';
  return m.provider === 'mock' ? 'mock' : `${m.provider} · ${m.model || 'default'}`;
}

export function Transcript({ turns, live, engine }: { turns: Turn[]; live: { label: string; text: string } | null; engine: EngineId }) {
  const ref = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [turns.length, live?.text]);
  if (!turns.length && !live) {
    return <p className="empty">The record is empty. Start the trial and the court reporter's transcript will appear here, turn by turn.</p>;
  }
  return (
    <ol className="transcript" ref={ref} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {turns.map((t, i) => (
        <li key={t.index} className={`tr side-${t.side}`}>
          {(i === 0 || turns[i - 1].phase !== t.phase) && <h4 className="tr-phase">{t.phase}</h4>}
          <div className="tr-line">
            <span className="tr-no">{String(t.index + 1).padStart(2, '0')}</span>
            <p>
              <b>{t.label}:</b> {t.text}
              <span className="tr-meta">
                {modelLabel(t.model, engine)}
                {t.fallback && <em title={t.error || ''}> · fallback line</em>}
              </span>
            </p>
          </div>
        </li>
      ))}
      {live && live.text && (
        <li className="tr live">
          <div className="tr-line"><span className="tr-no">··</span><p><b>{live.label}:</b> {live.text}<span className="caret" /></p></div>
        </li>
      )}
    </ol>
  );
}

export function CaseFilePanel({ c }: { c: CaseFile }) {
  return (
    <div className="casefile">
      <p className="docket">No. {c.docket} · {c.kind}</p>
      <p className="parties"><span className="p">{c.plaintiff}</span> <i>v.</i> <span className="d">{c.defendant}</span></p>
      <p>{c.summary}</p>
      <div className="cols">
        <section>
          <h4>Undisputed facts</h4>
          <ul>{c.facts.map((f) => <li key={f}>{f}</li>)}</ul>
        </section>
        <section>
          <h4>Exhibits</h4>
          <ul>{c.evidence.map((f) => <li key={f}>{f}</li>)}</ul>
          <h4>Standard of proof</h4>
          <p>{c.standard}</p>
        </section>
      </div>
      <details>
        <summary>Privileged files (only that side's agents see these)</summary>
        <div className="cols">
          <section className="priv p"><h4>{c.sides.plaintiff} theory</h4><p>{c.plaintiff_theory}</p>
            <h4>{c.plaintiff_witness.name}'s memory</h4><p>{c.plaintiff_witness.knowledge}</p></section>
          <section className="priv d"><h4>{c.sides.defendant} theory</h4><p>{c.defense_theory}</p>
            <h4>{c.defense_witness.name}'s memory</h4><p>{c.defense_witness.knowledge}</p></section>
        </div>
      </details>
    </div>
  );
}

export function CastPanel(props: {
  roles: Record<string, Role>; overrides: Record<string, RoleOverride>; engine: EngineId; disabled: boolean;
  onChange: (rid: string, ov: RoleOverride) => void;
}) {
  const { roles, overrides, engine, disabled, onChange } = props;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="cast">
      {engine === 'demo' && <p className="note">Scripted demo: lines come from the case file, no model is called. Personas and models take effect in the Claude or server engines.</p>}
      {ROLE_ORDER.map((rid) => {
        const r = roles[rid];
        if (!r) return null;
        const ov = overrides[rid] || {};
        const presets = CONFIG.persona_sets[r.persona_set] || [];
        const model = ov.model || r.model;
        const set = (patch: RoleOverride) => onChange(rid, { ...ov, ...patch });
        return (
          <div key={rid} className={`cast-card side-${r.side}`}>
            <Avatar look={r.look} robe={rid === 'judge'} />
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
                {engine === 'server' && (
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
                <textarea id={`ptext-${rid}`} rows={3} value={ov.persona ?? r.persona} disabled={disabled}
                  onChange={(e) => set({ persona: e.target.value })} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const EMPTY_CASE = {
  title: '', kind: 'civil', plaintiff: '', defendant: '', summary: '', facts: '', evidence: '',
  ptheory: '', dtheory: '', pwName: '', pwRole: '', pwKnow: '', dwName: '', dwRole: '', dwKnow: '',
};

export function CaseWriter({ onSubmit, disabled }: { onSubmit: (c: CaseFile) => void; disabled: boolean }) {
  const [f, setF] = useState(EMPTY_CASE);
  const field = (k: keyof typeof EMPTY_CASE, label: string, area = false, ph = '') => (
    <label className={area ? 'wide' : ''}>
      <span>{label}</span>
      {area ? <textarea id={`cw-${k}`} rows={3} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input id={`cw-${k}`} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </label>
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const criminal = f.kind === 'criminal';
    const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
    const label = (n: string) => (n.trim().split(/\s+/).pop() || 'WITNESS').toUpperCase();
    const c: CaseFile = {
      id: `custom-${Date.now()}`, title: f.title || `${f.plaintiff} v. ${f.defendant}`,
      docket: `2026-${criminal ? 'CR' : 'CV'}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
      kind: criminal ? 'Criminal' : 'Civil', plaintiff: f.plaintiff, defendant: f.defendant,
      sides: criminal ? { plaintiff: 'Prosecution', defendant: 'Defense' } : { plaintiff: 'Plaintiff', defendant: 'Defendant' },
      verdicts: criminal ? ['Guilty', 'Not Guilty'] : ['For the Plaintiff', 'For the Defendant'],
      standard: criminal ? 'proof beyond a reasonable doubt' : 'a preponderance of the evidence',
      summary: f.summary, facts: lines(f.facts), evidence: lines(f.evidence),
      plaintiff_theory: f.ptheory, defense_theory: f.dtheory,
      elements: '', next_step: criminal ? 'Sentencing or discharge will follow as the verdict requires.' : 'Any damages will be addressed at a later hearing.',
      plaintiff_witness: { name: f.pwName, label: `WITNESS ${label(f.pwName)}`, role: f.pwRole, knowledge: f.pwKnow, testimony: f.pwKnow, weakness: 'Nothing in particular.', weakness_q: 'there are details you are not sure about?' },
      defense_witness: { name: f.dwName, label: `WITNESS ${label(f.dwName)}`, role: f.dwRole, knowledge: f.dwKnow, testimony: f.dwKnow, weakness: 'Nothing in particular.', weakness_q: 'there are details you are not sure about?' },
    };
    onSubmit(c);
  };
  const ok = f.plaintiff && f.defendant && f.summary && f.pwName && f.dwName;
  return (
    <form className="writer" onSubmit={submit}>
      <p className="note">Write your own dispute. Each side's theory and each witness's memory is private to that agent, as in a real trial.</p>
      <div className="grid">
        {field('title', 'Case title', false, 'Optional: defaults to Plaintiff v. Defendant')}
        <label><span>Type</span>
          <select id="cw-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="civil">Civil</option><option value="criminal">Criminal</option>
          </select>
        </label>
        {field('plaintiff', f.kind === 'criminal' ? 'Prosecuting authority' : 'Plaintiff', false, f.kind === 'criminal' ? 'The State' : 'Who is suing')}
        {field('defendant', 'Defendant')}
        {field('summary', 'What happened', true)}
        {field('facts', 'Undisputed facts (one per line)', true)}
        {field('evidence', 'Exhibits (one per line)', true)}
        {field('ptheory', "Plaintiff/prosecution theory (private)", true)}
        {field('dtheory', 'Defense theory (private)', true)}
        {field('pwName', "Plaintiff's witness name")}
        {field('pwRole', 'Who they are', false, 'e.g. the plaintiff, an eyewitness')}
        {field('pwKnow', 'What they remember (private)', true)}
        {field('dwName', "Defense witness name")}
        {field('dwRole', 'Who they are')}
        {field('dwKnow', 'What they remember (private)', true)}
      </div>
      <button className="primary" disabled={!ok || disabled}>File this case</button>
    </form>
  );
}
