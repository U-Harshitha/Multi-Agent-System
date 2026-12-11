// Mirror of agents/prompting.py. Keep the two in sync.
import { LAW, systemOf } from '../config';
import type { Authority, CaseFile, Citation, CourtConfig, Role, RoleOverride, Step, Turn } from '../types';

const TOKEN = /\{\{\s*([\w.]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g;

export function lookup(ctx: any, path: string): any {
  let cur = ctx;
  for (const part of path.split('.')) {
    if (cur == null) return null;
    if (Array.isArray(cur) && /^\d+$/.test(part)) cur = cur[Number(part)];
    else if (typeof cur === 'object') cur = cur[part];
    else return null;
  }
  return cur ?? null;
}

function fmt(v: any, filt?: string): string {
  if (v == null) return '';
  if (Array.isArray(v)) {
    const items = v.map(String);
    if (filt === 'bullets') return items.map((x) => `- ${x}`).join('\n');
    if (filt === 'or') return items.join(' or ');
    return items.join(', ');
  }
  return String(v);
}

export function render(tpl: string, ctx: any): string {
  let out = tpl || '';
  for (let i = 0; i < 2; i++) out = out.replace(TOKEN, (_m, p, f) => fmt(lookup(ctx, p), f));
  return out;
}

export function resolveRoles(cfg: CourtConfig, c: CaseFile, overrides: Record<string, RoleOverride> = {}) {
  const system = systemOf(c);
  const roles: Record<string, Role> = {};
  for (const [rid, base] of Object.entries(cfg.roles)) {
    const role: Role = JSON.parse(JSON.stringify({ ...base, ...(system.roles[rid] || {}) }));
    const person = role.case_person ? (c as any)[role.case_person] : null;
    if (person) {
      role.name = person.name;
      role.label = person.label || 'THE WITNESS';
      role.title = person.role || role.title;
    }
    const ov = overrides[rid] || {};
    if (ov.name) role.name = ov.name;
    if (ov.model) role.model = ov.model;
    const presets = cfg.persona_sets[role.persona_set] || [];
    const pid = ov.persona_id || role.default_persona;
    const preset = presets.find((p) => p.id === pid) || presets[0];
    role.persona_id = preset?.id;
    role.persona = ov.persona || preset?.text || '';
    role.title = render(role.title, { sides: c.sides, case: c });
    role.id = rid;
    roles[rid] = role;
  }
  return roles;
}

// ---------------------------------------------------------------- grounding

export function authoritiesFor(c: CaseFile, limit = 8): Authority[] {
  const sid = systemOf(c).id;
  const pool = LAW.filter((a) => a.system === sid);
  if (c.authorities?.length) return c.authorities.map((id) => pool.find((a) => a.id === id)).filter(Boolean) as Authority[];
  const text = [c.kind, c.summary, c.plaintiff_theory, c.defense_theory].join(' ').toLowerCase();
  const words = new Set(text.match(/[a-z]{4,}/g) || []);
  const criminal = text.includes('criminal') || /^(guilty|accused)/i.test(c.verdicts[0] || '');
  const score = (a: Authority) => {
    let s = a.tags.filter((t) => text.includes(t)).length * 2;
    s += (a.text.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w, i, arr) => arr.indexOf(w) === i && words.has(w)).length * 0.2;
    if (a.tags.includes('standard')) s += a.tags.includes('criminal') === criminal ? 5 : -5;
    if (a.tags.includes('evidence')) s += 1.5;
    return s;
  };
  return [...pool].sort((a, b) => score(b) - score(a)).slice(0, limit);
}

const CITE_PATTERNS: [RegExp, string][] = [
  [/(?:(?<!\.)\bss?\.|\bsections?|§+)\s*(\d+[A-Z]?)(?:\s*(?:-|–|,|and|to)\s*(\d+[A-Z]?))?/gi, 's'],
  [/\b(?:rules?|R\.\s*Evid\.|FRE)\s*(\d+)(?:\([a-z0-9]+\))?(?:\s*(?:,|and|-)\s*(\d+))?/gi, 'r'],
  [/\barticle\s+(\d+[A-Z]?)/gi, 'a'],
];
const PRECEDENT = /\b\d+\s+U\.\s?S\.\s+\d+|\bAIR\s+\d{4}\s+SC\s+\d+|\(\d{4}\)\s*\d+\s+SCC\s+\d+|\b\d{4}\s+SCC\s+OnLine\s+\w+\s+\d+/gi;

export function citationKeys(text: string): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const [re, kind] of CITE_PATTERNS) {
    for (const m of (text || '').matchAll(re)) for (const g of m.slice(1)) if (g) keys[`${kind}:${g.toUpperCase()}`] = m[0].trim();
  }
  for (const m of (text || '').matchAll(PRECEDENT)) keys['p:' + m[0].toLowerCase().replace(/\s+/g, ' ')] = m[0].trim();
  return keys;
}

const ALLOWED: Record<string, Record<string, string>> = {};
export function checkCitations(text: string, systemId: string): Citation[] {
  if (!ALLOWED[systemId]) {
    ALLOWED[systemId] = {};
    for (const a of LAW) if (a.system === systemId) Object.assign(ALLOWED[systemId], citationKeys(a.cite));
  }
  if (!Object.keys(ALLOWED[systemId]).length) return []; // no authorities on file (debate): nothing to check
  return Object.entries(citationKeys(text)).map(([key, t]) => ({ key, text: t, verified: key in ALLOWED[systemId] }));
}

// ---------------------------------------------------------------- context & prompts

export function baseContext(cfg: CourtConfig, c: CaseFile, roles: Record<string, Role>) {
  const verdicts = c.verdicts;
  let seed = [...(c.id || c.title)].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  for (const rid of ['plaintiff_counsel', 'defense_counsel']) seed += [...(roles[rid].persona_id || '')].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const auths = authoritiesFor(c);
  const system = systemOf(c);
  const votes = system.mock_votes || ['5 to 1', '6 to 0'];
  return {
    system, case: c, sides: c.sides, roles,
    authorities: auths.map((a) => `${a.cite}: ${a.text}`),
    authority_cites: auths.map((a) => a.cite),
    mock: { verdict: verdicts[seed % verdicts.length], vote: seed % 3 ? votes[0] : votes[votes.length - 1] },
  };
}

export function formatTranscript(turns: Turn[]) {
  if (!turns.length) return '(The record is empty; this is the first statement.)';
  return turns.map((t) => `${t.label}: ${t.text}`).join('\n\n');
}

export interface Tpl { instruction: string; mock?: string; max_words?: number; phase: string }

export function buildPrompts(cfg: CourtConfig, role: Role, tpl: Tpl, turns: Turn[], ctx: any, extra: any = {}, mock?: string) {
  const local: any = { ...ctx, role, persona: role.persona, ...extra };
  const brief = { ...cfg.brief, ...(ctx.system?.brief || {}) };
  const prompts = { ...cfg.prompts, ...(ctx.system?.prompts || {}) };
  local.brief = role.sees.filter((s) => brief[s] && !(s === 'authorities' && !ctx.authorities?.length))
    .map((s) => render(brief[s], local)).filter((s) => s.trim()).join('\n\n');
  const system = render(prompts.system, local);
  local.step = tpl;
  local.instruction = render(tpl.instruction, local);
  local.transcript = formatTranscript(turns);
  return { system, user: render(prompts.turn, local), mock: render(mock ?? tpl.mock ?? '', local) };
}

/** An examination micro-step template with the system's (e.g. debate's) overrides. */
export function microTemplate(cfg: CourtConfig, system: { micro?: Record<string, any> }, name: string) {
  return { ...cfg.micro[name], ...(system.micro?.[name] || {}) };
}

export interface ExamState { round: number; last_question: string; objection: string }

export function examExtra(cfg: CourtConfig, step: Step, roles: Record<string, Role>, st: ExamState) {
  const kind = cfg.exam_kinds[step.kind!];
  return {
    exam: { label: kind.label, style: kind.style, max_rounds: step.max_rounds, ...st },
    examiner: roles[step.examiner!], witness: roles[step.witness!], opponent: roles[step.opponent!],
  };
}

export function examMock(step: Step, micro: string, round: number): string {
  const m = step.mock || {};
  const obj = m.objection || {};
  switch (micro) {
    case 'question': return m.questions?.[round - 1] ?? 'No further questions, {{system.address}}.';
    case 'answer': return m.answers?.[round - 1] ?? 'Yes.';
    case 'objection_check': return obj.round === round ? obj.text : 'NO OBJECTION';
    case 'ruling': return obj.ruling ?? 'Overruled.';
    case 'rephrase': return obj.rephrase ?? "I'll rephrase the question.";
  }
  return '';
}

// ---------------------------------------------------------------- parsing

export function parseVerdict(text: string, options: string[]): string | null {
  const m = /VERDICT:\s*(.+)/i.exec(text || '');
  if (!m) return null;
  const said = m[1].trim().replace(/^[.*\s]+|[.*\s]+$/g, '').toLowerCase();
  const exact = options.find((o) => o.toLowerCase() === said);
  if (exact) return exact;
  return [...options].sort((a, b) => b.length - a.length).find((o) => said.includes(o.toLowerCase())) || null;
}

export function parseObjection(text: string, address: string): string | null {
  const m = /^\W*OBJECTION\b\s*:?\s*([\s\S]*)$/i.exec((text || '').trim());
  if (!m) return null;
  const body = m[1].trim().split('\n')[0].trim();
  const i = body.indexOf(' - ');
  let ground = (i >= 0 ? body.slice(0, i) : body).trim().replace(/\.$/, '') || 'Improper question';
  const reason = i >= 0 ? body.slice(i + 3).trim() : '';
  ground = ground[0].toUpperCase() + ground.slice(1);
  return `Objection, ${address}. ${ground}.` + (reason ? ` ${reason[0].toUpperCase()}${reason.slice(1)}` : '');
}

export function isSustained(text: string) {
  const t = (text || '').toLowerCase();
  const s = t.indexOf('sustain'), o = t.indexOf('overrul');
  return s !== -1 && (o === -1 || s < o);
}

export const endsExam = (text: string) => /no further questions/i.test(text || '');
