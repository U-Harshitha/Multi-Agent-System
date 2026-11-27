// Mirror of agents/prompting.py. Keep the two in sync.
import type { CaseFile, CourtConfig, Role, RoleOverride, Step, Turn } from '../types';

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
  let out = tpl;
  for (let i = 0; i < 2; i++) out = out.replace(TOKEN, (_m, p, f) => fmt(lookup(ctx, p), f));
  return out;
}

export function resolveRoles(cfg: CourtConfig, c: CaseFile, overrides: Record<string, RoleOverride> = {}) {
  const roles: Record<string, Role> = {};
  for (const [rid, base] of Object.entries(cfg.roles)) {
    const role: Role = JSON.parse(JSON.stringify(base));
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

export function baseContext(cfg: CourtConfig, c: CaseFile, roles: Record<string, Role>) {
  const verdicts = c.verdicts;
  const seed = [...(c.id || c.title)].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return {
    court: cfg.court, case: c, sides: c.sides, roles,
    mock: { verdict: verdicts[seed % verdicts.length], vote: seed % 3 ? '5 to 1' : '6 to 0' },
  };
}

export function formatTranscript(turns: Turn[]) {
  if (!turns.length) return '(The record is empty; this is the first statement.)';
  return turns.map((t) => `${t.label}: ${t.text}`).join('\n\n');
}

export function buildPrompts(cfg: CourtConfig, role: Role, step: Step, turns: Turn[], ctx: any) {
  const local: any = { ...ctx, role, persona: role.persona };
  local.brief = role.sees.filter((s) => cfg.brief[s]).map((s) => render(cfg.brief[s], local)).filter((s) => s.trim()).join('\n\n');
  const system = render(cfg.prompts.system, local);
  local.step = step;
  local.instruction = render(step.instruction, local);
  local.transcript = formatTranscript(turns);
  return { system, user: render(cfg.prompts.turn, local), mock: render(step.mock, local) };
}

export function parseVerdict(text: string, options: string[]): string | null {
  const m = /VERDICT:\s*(.+)/i.exec(text || '');
  if (!m) return null;
  const said = m[1].trim().replace(/^[.*\s]+|[.*\s]+$/g, '').toLowerCase();
  const exact = options.find((o) => o.toLowerCase() === said);
  if (exact) return exact;
  return [...options].sort((a, b) => b.length - a.length).find((o) => said.includes(o.toLowerCase())) || null;
}
