// In-browser trial runner: same procedure as backend/orchestrator.py.
import { systemOf } from '../config';
import type { CaseFile, CourtConfig, Role, RoleOverride, Step, TrialEvent, Turn, TurnKind } from '../types';
import {
  baseContext, buildPrompts, checkCitations, endsExam, examExtra, examMock, ExamState, isSustained, microTemplate, parseObjection,
  parseVerdict, render, resolveRoles, Tpl,
} from './template';

export interface GenerateArgs {
  role: Role; step: Step; micro?: string; exam?: ExamState; system: string; user: string; mock: string;
  signal: AbortSignal; onText: (text: string) => void; turns: Turn[]; maxWords: number;
}
export type Generate = (a: GenerateArgs) => Promise<{ text: string; fallback?: boolean; error?: string | null; model?: Role['model'] }>;

export interface RunOptions {
  cfg: CourtConfig; caseFile: CaseFile; overrides: Record<string, RoleOverride>;
  generate: Generate; emit: (e: TrialEvent) => void; signal: AbortSignal;
  objections?: boolean; maxRounds?: number;
  /** Resolves when the viewer is ready for the next turn (keeps generation at most one turn ahead). */
  ready?: () => Promise<void>;
}

export async function runLocalTrial(o: RunOptions): Promise<string | null> {
  const { cfg, caseFile, overrides, generate, emit, signal } = o;
  const system = systemOf(caseFile);
  const roles = resolveRoles(cfg, caseFile, overrides);
  const ctx = baseContext(cfg, caseFile, roles);
  const turns: Turn[] = [];
  let verdict: string | null = null;
  const stop = () => signal.aborted;
  emit({ type: 'start', roles });

  async function say(speaker: string, step: Step, tpl: Tpl, kind: TurnKind, opts: {
    micro?: string; exam?: ExamState; extra?: any; mock?: string; onStand?: string | null; silent?: boolean;
  } = {}): Promise<Turn | { text: string; silent: true; fallback?: boolean } | null> {
    if (o.ready && !opts.silent) await o.ready();
    if (stop()) return null;
    const role = roles[speaker];
    const index = turns.length;
    if (!opts.silent) emit({ type: 'turn_start', index, step: step.id, phase: tpl.phase, speaker, kind, on_stand: opts.onStand ?? null });
    const p = buildPrompts(cfg, role, tpl, turns, ctx, opts.extra, opts.mock);
    const out = await generate({
      role, step, micro: opts.micro, exam: opts.exam, ...p, turns, signal, maxWords: tpl.max_words || 150,
      onText: (text) => !opts.silent && emit({ type: 'delta', index, text }),
    });
    if (stop()) return null;
    if (opts.silent) return { text: out.text, silent: true, fallback: out.fallback };
    return push(speaker, step, tpl.phase, kind, out.text, out, opts.onStand);
  }

  function push(speaker: string, step: Step, phase: string, kind: TurnKind, text: string, out: any, onStand?: string | null, extra: Partial<Turn> = {}) {
    const role = roles[speaker];
    const turn: Turn = {
      index: turns.length, step: step.id, phase, speaker, name: role.name, label: role.label, side: role.side, kind,
      on_stand: onStand ?? null, text: text.trim(), model: out.model || role.model, fallback: !!out.fallback, error: out.error ?? null,
      ...extra,
    };
    if (kind === 'ruling') turn.ruling = isSustained(turn.text) ? 'sustained' : 'overruled';
    turn.citations = checkCitations(turn.text, system.id);
    turns.push(turn);
    emit({ type: 'turn', ...turn });
    return turn;
  }

  for (const step of system.procedure) {
    if (stop()) return null;
    const phase = render(step.phase, ctx);
    if (step.type === 'exam') {
      const w = step.witness!;
      const st: ExamState = { round: 1, last_question: '', objection: '' };
      const rounds = Math.min(step.max_rounds || 3, o.maxRounds || 99);
      const micro = (name: string, speaker: string, kind: TurnKind, silent = false) =>
        say(speaker, step, { ...microTemplate(cfg, system, name), phase }, kind, {
          micro: name, exam: { ...st }, extra: examExtra(cfg, step, roles, st), mock: examMock(step, name, st.round), onStand: w, silent,
        });
      for (let r = 1; r <= rounds; r++) {
        st.round = r; st.objection = '';
        const q = await micro('question', step.examiner!, 'question');
        if (!q) return null;
        if (endsExam(q.text)) break;
        st.last_question = q.text;
        if (o.objections !== false && system.objections !== false) {
          const chk = await micro('objection_check', step.opponent!, 'objection', true);
          if (!chk) return null;
          const objection = parseObjection(chk.text, system.address);
          if (objection) {
            if (o.ready) await o.ready();
            emit({ type: 'turn_start', index: turns.length, step: step.id, phase, speaker: step.opponent!, kind: 'objection', on_stand: w });
            push(step.opponent!, step, phase, 'objection', objection, chk, w);
            st.objection = objection;
            const ruling = await micro('ruling', 'judge', 'ruling');
            if (!ruling) return null;
            if (isSustained(ruling.text)) {
              const q2 = await micro('rephrase', step.examiner!, 'question');
              if (!q2) return null;
              st.last_question = q2.text;
            }
          }
        }
        if (!(await micro('answer', w, 'answer'))) return null;
      }
      // a rounds cap hit without "no further questions": close the examination
      if (turns.length && !endsExam(turns[turns.length - 1].text) && turns[turns.length - 1].kind === 'answer' && o.maxRounds) {
        push(step.examiner!, step, phase, 'question', `No further questions, ${system.address}.`, {}, w);
      }
    } else {
      const t = await say(step.speaker!, step, { instruction: step.instruction!, mock: step.mock, max_words: step.max_words, phase }, 'speech',
        { onStand: step.on_stand ?? null });
      if (!t) return null;
      if (step.verdict) {
        verdict = parseVerdict(t.text, caseFile.verdicts);
        emit({ type: 'verdict', verdict });
      }
    }
  }
  emit({ type: 'done', verdict });
  return verdict;
}
