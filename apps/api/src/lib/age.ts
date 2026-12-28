import { HttpError } from "./errors";

export const MIN_MEMBER_AGE = 10;
export const MAX_MEMBER_AGE = 17;

export function ageOn(value: Date, on = new Date()) {
  let age = on.getUTCFullYear() - value.getUTCFullYear();
  const month = on.getUTCMonth() - value.getUTCMonth();
  if (month < 0 || (month === 0 && on.getUTCDate() < value.getUTCDate())) age -= 1;
  return age;
}

export function parseBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, "Date of birth must be YYYY-MM-DD");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, "Date of birth is not a valid date");
  return date;
}

export function assertMemberAge(dateOfBirth: Date | string | null | undefined, required = true) {
  if (!dateOfBirth) {
    if (required) throw new HttpError(400, "Date of birth is required. Members must be 10 to 17 years old.");
    return null;
  }
  const birth = typeof dateOfBirth === "string" ? parseBirthDate(dateOfBirth) : dateOfBirth;
  const age = ageOn(birth);
  if (age < MIN_MEMBER_AGE || age > MAX_MEMBER_AGE) {
    throw new HttpError(400, `Members must be between ${MIN_MEMBER_AGE} and ${MAX_MEMBER_AGE} years old`);
  }
  return birth;
}
