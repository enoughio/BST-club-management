const ROLE_ICONS: Record<string, string> = {
  PREPARED_SPEAKER: "🎤",
  TIMEKEEPER: "⏱️",
  FILLER_COUNTER: "🔢",
  LISTENER: "👂",
  LANGUAGE_EVALUATOR: "📖",
  OPEN_MIC_COORDINATOR: "🎙️",
  MOC: "🎬",
  CHIEF_EVALUATOR: "⭐",
  SPEECH_EVALUATOR: "📝",
};

export function roleIcon(role: string) {
  return ROLE_ICONS[role] || "•";
}

export function ageOn(value: string | Date, on: Date = new Date()) {
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return null;
  let age = on.getFullYear() - birth.getFullYear();
  const month = on.getMonth() - birth.getMonth();
  if (month < 0 || (month === 0 && on.getDate() < birth.getDate())) age -= 1;
  return age < 0 ? 0 : age;
}

export const MIN_MEMBER_AGE = 10;
export const MAX_MEMBER_AGE = 17;

export function ageBracket(age: number) {
  if (age < MIN_MEMBER_AGE) return "Under 10";
  if (age <= 13) return "Ages 10–13";
  if (age <= MAX_MEMBER_AGE) return "Ages 14–17";
  return "18+";
}

export function memberAgeError(dateOfBirth: string) {
  if (!dateOfBirth) return "Date of birth is required. Members must be 10 to 17 years old.";
  const age = ageOn(dateOfBirth);
  if (age == null) return "Enter a valid date of birth.";
  if (age < MIN_MEMBER_AGE || age > MAX_MEMBER_AGE) return "Members must be between 10 and 17 years old.";
  return null;
}

export function nextBirthday(value: string | Date, from: Date = new Date()) {
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return null;
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const next = new Date(from.getFullYear(), birth.getMonth(), birth.getDate());
  if (next < start) next.setFullYear(next.getFullYear() + 1);
  const days = Math.round((next.getTime() - start.getTime()) / 86400000);
  return { date: next, days };
}

export function gradeLabel(grade?: string | null) {
  if (!grade?.trim()) return null;
  return /^grade\b/i.test(grade.trim()) ? grade.trim() : `Grade ${grade.trim()}`;
}
