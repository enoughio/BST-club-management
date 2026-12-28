import { AGENDA_ROLES } from "./serialize";

export const DEFAULT_ROLE_TIME_LIMITS: Record<(typeof AGENDA_ROLES)[number], number> = {
  MOC: 3,
  PREPARED_SPEAKER: 7,
  SPEECH_EVALUATOR: 3,
  CHIEF_EVALUATOR: 5,
  TIMEKEEPER: 2,
  FILLER_COUNTER: 2,
  LISTENER: 2,
  LANGUAGE_EVALUATOR: 2,
  OPEN_MIC_COORDINATOR: 3,
};

export function normalizeRoleTimeLimits(value: unknown): Record<string, number> {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const limits: Record<string, number> = { ...DEFAULT_ROLE_TIME_LIMITS };
  for (const role of AGENDA_ROLES) {
    const raw = source[role];
    const minutes = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= 120) limits[role] = minutes;
  }
  return limits;
}

export function roleTimeLimit(limits: Record<string, number>, role: string) {
  return limits[role] || DEFAULT_ROLE_TIME_LIMITS[role as keyof typeof DEFAULT_ROLE_TIME_LIMITS] || 3;
}
