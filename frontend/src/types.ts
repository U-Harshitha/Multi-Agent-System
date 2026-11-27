export type Side = 'court' | 'plaintiff' | 'defendant';

export interface ModelCfg {
  provider: string;
  model?: string;
  tier?: 'complex' | 'default' | 'quick';
  base_url?: string;
}

export interface Look {
  skin: string; hair: string; hairStyle: string; outfit: string; accent: string;
  prop?: string; glasses?: boolean;
}

export interface Role {
  id: string; name: string; title: string; label: string; side: Side;
  persona_set: string; default_persona: string; persona_id?: string; persona?: string;
  sees: string[]; model: ModelCfg; look: Look; case_person?: string;
}

export interface Persona { id: string; label: string; text: string }

export interface Witness {
  name: string; label: string; role: string; knowledge: string;
  testimony?: string; weakness?: string; weakness_q?: string;
}

export interface CaseFile {
  id: string; title: string; docket: string; kind: string;
  plaintiff: string; defendant: string;
  sides: { plaintiff: string; defendant: string };
  verdicts: string[]; standard: string; summary: string;
  facts: string[]; evidence: string[];
  plaintiff_theory: string; defense_theory: string;
  elements?: string; next_step?: string;
  plaintiff_witness: Witness; defense_witness: Witness;
}

export interface Step {
  id: string; phase: string; speaker: string; max_words: number;
  instruction: string; mock: string; on_stand?: string;
}

export interface CourtConfig {
  court: { name: string; courtroom: string };
  model_tiers: Record<string, { label: string; anthropic_model: string }>;
  roles: Record<string, Role>;
  persona_sets: Record<string, Persona[]>;
  prompts: { system: string; turn: string };
  brief: Record<string, string>;
  procedure: Step[];
  cases: CaseFile[];
}

export interface RoleOverride { persona_id?: string; persona?: string; model?: ModelCfg; name?: string }

export interface Turn {
  index: number; step: string; phase: string; speaker: string; name: string; label: string;
  side: Side; text: string; model?: ModelCfg; fallback?: boolean; error?: string | null;
}

export type TrialEvent =
  | { type: 'start'; roles: Record<string, Role>; steps: { id: string; phase: string; speaker: string }[] }
  | { type: 'turn_start'; index: number; step: string; phase: string; speaker: string }
  | { type: 'delta'; index: number; text: string }
  | ({ type: 'turn' } & Turn)
  | { type: 'verdict'; verdict: string | null }
  | { type: 'done'; verdict: string | null; metrics?: any }
  | { type: 'error'; message: string };
