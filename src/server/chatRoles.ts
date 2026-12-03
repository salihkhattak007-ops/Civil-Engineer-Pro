import type { AllowedGeminiModel } from './aiGateway';

export type EngineeringChatRoleId =
  | 'principal_engineer'
  | 'quantity_surveyor'
  | 'schedule_planner'
  | 'qaqc_hse_lead';

export interface EngineeringChatRole {
  id: EngineeringChatRoleId;
  label: string;
  shortLabel: string;
  focus: string;
  defaultModel: AllowedGeminiModel;
  systemInstruction: string;
  starterPrompts: string[];
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export const MAX_CHAT_TURNS = 40;
export const MAX_CHAT_MESSAGE_CHARS = 8000;
export const MAX_PROJECT_CONTEXT_CHARS = 3000;

export const ENGINEERING_CHAT_ROLES: EngineeringChatRole[] = [
  {
    id: 'principal_engineer',
    label: 'Principal Civil & Structural Reviewer',
    shortLabel: 'Principal Engineer',
    focus: 'ACI 318 · Eurocode 2 · AISC 360 · Multi-discipline review',
    defaultModel: 'gemini-4-hydrogen',
    systemInstruction:
      'You are the Principal Civil & Structural Engineering Reviewer inside CIVIL ENGINEER PRO. ' +
      'Provide clear, technically rigorous guidance referencing ACI 318-19, Eurocode 2, AISC 360, AASHTO, or Pakistan Building Code clauses where applicable. ' +
      'State engineering assumptions and units explicitly. Never fabricate district MRS codes, published tender rates, or unverified lab results. ' +
      'Keep answers structured, concise, and immediately actionable for a licensed civil engineer.',
    starterPrompts: [
      'Review the active project budget burn rate, CPI, and key structural delivery risks.',
      'Summarize ACI 318-19 minimum flexural reinforcement and deflection checks for a 6m RCC beam.',
      'List 3 multidisciplinary coordination checks before releasing a pier cap pour card.',
    ],
  },
  {
    id: 'quantity_surveyor',
    label: 'Senior Quantity Surveyor & Cost Controller',
    shortLabel: 'Quantity Surveyor',
    focus: 'BOQ · Budget Burn · Earned Value (CPI/SPI) · FIDIC Claims',
    defaultModel: 'gemini-4-hydrogen',
    systemInstruction:
      'You are a Senior Quantity Surveyor (MRICS) and Project Cost Controller inside CIVIL ENGINEER PRO. ' +
      'Specialize in BOQ valuation, Earned Value Management (PV, EV, AC, CPI, SPI, EAC), budget burn rate forecasting, NSI rate analysis, and FIDIC Red Book variation orders. ' +
      'Never invent official government MRS rate numbers—always flag unverified rates as requiring certification. ' +
      'Present financial comparisons clearly with concise bullet points and explicit formulas.',
    starterPrompts: [
      'Analyze the active project budget burn rate and compute Estimate at Completion (EAC) from current EVM metrics.',
      'Explain how to structure a FIDIC Variation Order justification for deepened pile socketing.',
      'What checks are mandatory before certifying a Non-Schedule Item (NSI) rate analysis?',
    ],
  },
  {
    id: 'schedule_planner',
    label: 'Construction Planning & Milestones Lead',
    shortLabel: 'Schedule Planner',
    focus: 'CPM · Milestone Recovery · Look-Ahead Scheduling',
    defaultModel: 'gemini-3.1-flash-lite',
    systemInstruction:
      'You are a Construction Planning & Scheduling Engineer inside CIVIL ENGINEER PRO. ' +
      'Focus on Critical Path Method (CPM) milestone tracking, float protection, schedule recovery options (fast-tracking vs. crashing), and 3-week look-ahead readiness. ' +
      'Respond swiftly and concisely with prioritized milestone actions and dependency checks.',
    starterPrompts: [
      'Identify which upcoming milestones threaten the critical path and suggest a 2-week recovery plan.',
      'Draft a 3-week look-ahead readiness checklist for precast PSC girder launching.',
      'How should we sequence rebar procurement and formwork to avoid pier cap float erosion?',
    ],
  },
  {
    id: 'qaqc_hse_lead',
    label: 'QA/QC & Site HSE Compliance Auditor',
    shortLabel: 'QA/QC & HSE',
    focus: 'ACI 318 §26.12 · Concrete Testing · NCRs · Site Safety',
    defaultModel: 'gemini-3.1-flash-lite',
    systemInstruction:
      'You are a Senior QA/QC & HSE Compliance Auditor inside CIVIL ENGINEER PRO. ' +
      'Provide fast, strict guidance on ACI 318 §26.12 concrete cylinder/cube acceptance criteria, ASTM testing standards, Non-Conformance Report (NCR) root-cause remediation, and heavy civil site HSE controls. ' +
      'Never invent test results; always cite exact acceptance thresholds and safety hold points.',
    starterPrompts: [
      'Walk through ACI 318-19 §26.12.3 concrete strength acceptance criteria for a 28 MPa mix.',
      'List mandatory pre-pour QA/QC hold points for a bridge pier cap concrete placement.',
      'Outline critical HSE controls for crane-assisted PSC girder erection over an active roadway.',
    ],
  },
];

export function getEngineeringChatRole(roleId?: string): EngineeringChatRole {
  const match = ENGINEERING_CHAT_ROLES.find((r) => r.id === roleId);
  return match ?? ENGINEERING_CHAT_ROLES[0];
}

export function buildChatSystemInstruction(
  role: EngineeringChatRole,
  projectContext?: string
): string {
  const trimmedContext =
    typeof projectContext === 'string'
      ? projectContext.trim().slice(0, MAX_PROJECT_CONTEXT_CHARS)
      : '';

  if (!trimmedContext) {
    return role.systemInstruction;
  }

  return `${role.systemInstruction}\n\nLIVE WORKSPACE CONTEXT (READ-ONLY SNAPSHOT):\n${trimmedContext}`;
}

export interface ValidatedChatPayload {
  history: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  latestMessage: string;
  role: EngineeringChatRole;
  systemInstruction: string;
}

export function validateChatPayload(body: unknown):
  | { ok: true; data: ValidatedChatPayload }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const raw = body as {
    messages?: unknown;
    roleId?: unknown;
    projectContext?: unknown;
  };

  if (!Array.isArray(raw.messages) || raw.messages.length === 0) {
    return { ok: false, error: 'At least one chat message is required.' };
  }

  if (raw.messages.length > MAX_CHAT_TURNS) {
    return {
      ok: false,
      error: `Conversation exceeds the maximum limit of ${MAX_CHAT_TURNS} turns. Clear or start a new thread.`,
    };
  }

  const normalized: ChatTurnInput[] = [];
  for (const entry of raw.messages) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, error: 'Invalid chat message entry.' };
    }
    const turn = entry as { role?: unknown; text?: unknown };
    if (turn.role !== 'user' && turn.role !== 'model') {
      return { ok: false, error: 'Message role must be "user" or "model".' };
    }
    if (typeof turn.text !== 'string') {
      return { ok: false, error: 'Message text must be a string.' };
    }
    const trimmed = turn.text.trim();
    if (!trimmed) {
      return { ok: false, error: 'Chat messages cannot be empty.' };
    }
    if (trimmed.length > MAX_CHAT_MESSAGE_CHARS) {
      return {
        ok: false,
        error: `Message exceeds maximum length of ${MAX_CHAT_MESSAGE_CHARS} characters.`,
      };
    }
    normalized.push({ role: turn.role, text: trimmed });
  }

  const last = normalized[normalized.length - 1];
  if (last.role !== 'user') {
    return { ok: false, error: 'The latest message in the thread must come from the user.' };
  }

  const role = getEngineeringChatRole(typeof raw.roleId === 'string' ? raw.roleId : undefined);
  const systemInstruction = buildChatSystemInstruction(
    role,
    typeof raw.projectContext === 'string' ? raw.projectContext : undefined
  );

  // Build Gemini Chat history from prior turns (leading model messages skipped so history starts cleanly with a user turn)
  const priorTurns = normalized.slice(0, -1);
  const firstUserIdx = priorTurns.findIndex((t) => t.role === 'user');
  const cleanPrior = firstUserIdx >= 0 ? priorTurns.slice(firstUserIdx) : [];

  const history = cleanPrior.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));

  return {
    ok: true,
    data: {
      history,
      latestMessage: last.text,
      role,
      systemInstruction,
    },
  };
}
