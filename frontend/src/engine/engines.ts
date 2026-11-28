import type { CaseFile, ModelCfg, RoleOverride } from '../types';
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

/** Python backend (FastAPI). URLs are relative to the app's base path (/ or /courtroom/). */
export const apiUrl = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

export async function serverAvailable(): Promise<boolean> {
  if ((window as any).claude) return false;
  try {
    const r = await fetch(apiUrl('health'), { signal: AbortSignal.timeout(4000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** The model each role uses on this server (set by COURT_PROVIDER on the host). */
export async function serverModels(): Promise<Record<string, ModelCfg>> {
  const cfg = await (await fetch(apiUrl('config'))).json();
  return Object.fromEntries(Object.entries(cfg.roles).map(([rid, r]: [string, any]) => [rid, r.model]));
}

/** One short request per turn: the browser drives the procedure, the server runs the role's model. */
export function serverGenerate(caseFile: CaseFile, custom: boolean, overrides: Record<string, RoleOverride>): Generate {
  return async ({ step, turns, mock, signal }) => {
    try {
      const body = { ...(custom ? { case: caseFile } : { case_id: caseFile.id }), roles: overrides, step: step.id,
        transcript: turns.map((t) => ({ label: t.label, text: t.text })) };
      const r = await fetch(apiUrl('turn'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
      if (!r.ok) throw new Error(`server returned ${r.status}`);
      return await r.json();
    } catch (e: any) {
      if (signal.aborted) return { text: '' };
      return { text: mock, fallback: true, error: e?.message || 'server unreachable' };
    }
  };
}
