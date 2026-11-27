import type { CaseFile, RoleOverride, TrialEvent } from '../types';
import type { Generate } from './runner';

/** Scripted lines from courtroom.json: works offline with no model at all. */
export const mockGenerate: Generate = async ({ mock }) => ({ text: mock });

/** Claude through the claude.ai artifact runtime (window.claude.use('sample')). */
export async function getClaudeSample(): Promise<any | null> {
  const c = (window as any).claude;
  if (!c?.use) return null;
  try {
    return await c.use('sample');
  } catch {
    return null;
  }
}

export class EngineStop extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export function claudeGenerate(sample: any): Generate {
  return async ({ role, system, user, mock, signal, onText }) => {
    try {
      const { text } = await sample(`${system}\n\n---\n\n${user}`, {
        modelTier: role.model.tier || 'default',
        effort: 'low',
        cache: false,
        signal,
        onText: ({ text }: { text: string }) => onText(text),
      });
      return { text };
    } catch (e: any) {
      const code = e?.code || 'upstream_error';
      if (code === 'cancelled') return { text: e?.text || '' };
      if (['not_granted', 'sampling_disabled', 'rate_limited', 'session_expired'].includes(code)) {
        throw new EngineStop(code, e?.message || code);
      }
      return { text: mock, fallback: true, error: code };
    }
  };
}

/** Python backend (FastAPI): streams events over SSE from /api/trial/stream. */
export async function serverAvailable(): Promise<boolean> {
  if ((window as any).claude) return false;
  try {
    const r = await fetch('/api/health', { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

export async function runServerTrial(opts: {
  caseFile: CaseFile; custom: boolean; overrides: Record<string, RoleOverride>;
  emit: (e: TrialEvent) => void; signal: AbortSignal;
}) {
  const body = JSON.stringify(opts.custom ? { case: opts.caseFile, roles: opts.overrides } : { case_id: opts.caseFile.id, roles: opts.overrides });
  const resp = await fetch('/api/trial/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: opts.signal });
  if (!resp.ok || !resp.body) throw new Error(`Server returned ${resp.status}`);
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const chunks = buf.split('\n\n');
    buf = chunks.pop() || '';
    for (const c of chunks) if (c.startsWith('data: ')) opts.emit(JSON.parse(c.slice(6)));
  }
}
