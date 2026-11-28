import raw from '../../shared/courtroom.json';
import law from '../../shared/law.json';
import type { Authority, CaseFile, CourtConfig, LegalSystem } from './types';

export const CONFIG = raw as unknown as CourtConfig;
export const LAW = (law as unknown as { authorities: Authority[] }).authorities;

export const systemOf = (c: CaseFile): LegalSystem & { id: string } => {
  const id = c.system && CONFIG.systems[c.system] ? c.system : 'us';
  return { ...CONFIG.systems[id], id };
};
