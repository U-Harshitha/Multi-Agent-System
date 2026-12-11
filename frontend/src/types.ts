export type Side = 'court' | 'plaintiff' | 'defendant';
export type TurnKind = 'speech' | 'question' | 'answer' | 'objection' | 'ruling';

export interface ModelCfg {
  provider: string;
  model?: string;
  tier?: 'complex' | 'default' | 'quick';
  base_url?: string;
}

export interface Look {
  skin: string; hair: string; hairStyle: string; outfit: string; accent: string;
  prop?: string; glasses?: boolean; tie?: string; pocket?: boolean; bands?: boolean;
}

export interface Role {
  id: string; name: string; title: string; label: string; side: Side;
  persona_set: string; default_persona: string; persona_id?: string; persona?: string;
  sees: string[]; model: ModelCfg; look: Look; case_person?: string;
}

export interface Persona { id: string; label: string; text: string }

export interface Witness {
  name: string; label: string; role: string; knowledge: string;
  testimony?: string; weakness?: string; weakness_q?: string; admission?: string; admitted?: string;
}

export interface CaseFile {
  id: string; system?: 'us' | 'india' | 'debate'; title: string; docket: string; kind: string;
  plaintiff: string; defendant: string;
  sides: { plaintiff: string; defendant: string };
  verdicts: string[]; standard: string; summary: string;
  facts: string[]; evidence: string[];
  plaintiff_theory: string; defense_theory: string;
  elements?: string; next_step?: string; authorities?: string[];
  plaintiff_witness: Witness; defense_witness: Witness;
}

export interface ExamMock {
  questions: string[]; answers: string[];
  objection?: { round: number; text: string; ruling: string; sustained: boolean; rephrase?: string };
}

export interface Step {
  id: string; phase: string; type?: 'exam'; speaker?: string; max_words?: number;
  instruction?: string; mock?: any; verdict?: boolean;
  kind?: string; on_stand?: string; examiner?: string; witness?: string; opponent?: string; max_rounds?: number;
}

export interface LegalSystem {
  label: string; court: { name: string; courtroom: string }; address: string; has_jury: boolean;
  verdict_eyebrow: string; conventions: string; objection_grounds: string;
  roles: Record<string, Partial<Role>>; procedure: Step[];
  mode?: 'court' | 'debate'; objections?: boolean; mock_votes?: string[];
  prompts?: Record<string, string>; brief?: Record<string, string>; micro?: Record<string, Partial<{ instruction: string; max_words: number }>>;
}

export interface CourtConfig {
  model_tiers: Record<string, { label: string; anthropic_model: string }>;
  roles: Record<string, Role>;
  persona_sets: Record<string, Persona[]>;
  prompts: { system: string; turn: string };
  brief: Record<string, string>;
  micro: Record<string, { max_words: number; instruction: string }>;
  exam_kinds: Record<string, { label: string; style: string }>;
  systems: Record<string, LegalSystem>;
  cases: CaseFile[];
}

export interface Authority { id: string; system: string; tags: string[]; cite: string; text: string }

export interface RoleOverride { persona_id?: string; persona?: string; model?: ModelCfg; name?: string }

export interface Citation { key: string; text: string; verified: boolean }

export interface Turn {
  index: number; step: string; phase: string; speaker: string; name: string; label: string;
  side: Side; text: string; kind: TurnKind; on_stand?: string | null; ruling?: 'sustained' | 'overruled';
  model?: ModelCfg; fallback?: boolean; error?: string | null; citations?: Citation[];
}

export type TrialEvent =
  | { type: 'start'; roles: Record<string, Role> }
  | { type: 'turn_start'; index: number; step: string; phase: string; speaker: string; kind: TurnKind; on_stand?: string | null }
  | { type: 'delta'; index: number; text: string }
  | ({ type: 'turn' } & Turn)
  | { type: 'verdict'; verdict: string | null }
  | { type: 'done'; verdict: string | null }
  | { type: 'error'; message: string };
