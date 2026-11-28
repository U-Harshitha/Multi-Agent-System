// In-browser trial runner (same procedure as backend/orchestrator.py).
import type { CaseFile, CourtConfig, Role, RoleOverride, Step, TrialEvent, Turn } from '../types';
import { baseContext, buildPrompts, parseVerdict, resolveRoles } from './template';

export interface GenerateArgs {
  role: Role; step: Step; system: string; user: string; mock: string;
  signal: AbortSignal; onText: (text: string) => void; turns: Turn[];
}
export type Generate = (a: GenerateArgs) => Promise<{ text: string; fallback?: boolean; error?: string | null; model?: Role['model'] }>;

export async function runLocalTrial(opts: {
  cfg: CourtConfig; caseFile: CaseFile; overrides: Record<string, RoleOverride>;
  generate: Generate; emit: (e: TrialEvent) => void; signal: AbortSignal;
}) {
  const { cfg, caseFile, overrides, generate, emit, signal } = opts;
  const roles = resolveRoles(cfg, caseFile, overrides);
  const ctx = baseContext(cfg, caseFile, roles);
  const turns: Turn[] = [];
  let verdict: string | null = null;
  emit({ type: 'start', roles, steps: cfg.procedure.map((s) => ({ id: s.id, phase: s.phase, speaker: s.speaker })) });
  for (const [i, step] of cfg.procedure.entries()) {
    if (signal.aborted) return;
    const role = roles[step.speaker];
    emit({ type: 'turn_start', index: i, step: step.id, phase: step.phase, speaker: role.id });
    const p = buildPrompts(cfg, role, step, turns, ctx);
    const out = await generate({ role, step, ...p, turns, signal, onText: (text) => emit({ type: 'delta', index: i, text }) });
    if (signal.aborted) return;
    const turn: Turn = {
      index: i, step: step.id, phase: step.phase, speaker: role.id, name: role.name, label: role.label,
      side: role.side, text: out.text.trim(), model: out.model || role.model, fallback: !!out.fallback, error: out.error ?? null,
    };
    turns.push(turn);
    emit({ type: 'turn', ...turn });
    if (step.id === 'deliberate') {
      verdict = parseVerdict(turn.text, caseFile.verdicts);
      emit({ type: 'verdict', verdict });
    }
  }
  emit({ type: 'done', verdict });
}
