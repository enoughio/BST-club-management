import type { ApplicationKind, FeePeriod } from "@prisma/client";
import { HttpError } from "./errors";

export const FEE_PERIODS = ["QUARTERLY", "HALF_YEAR", "ANNUAL"] as const;

export type ClubFees = {
  membershipFeeAmount: number;
  halfYearFeeAmount: number | null;
  quarterlyFeeAmount: number | null;
  registrationFeeAmount: number | null;
};

export function tenureFee(club: ClubFees, feePeriod: FeePeriod) {
  if (feePeriod === "QUARTERLY") {
    if (club.quarterlyFeeAmount == null) throw new HttpError(400, "This club does not offer a 3-month tenure");
    return club.quarterlyFeeAmount;
  }
  if (feePeriod === "HALF_YEAR") {
    if (club.halfYearFeeAmount == null) throw new HttpError(400, "This club does not offer a 6-month tenure");
    return club.halfYearFeeAmount;
  }
  return club.membershipFeeAmount;
}

export function registrationFee(club: ClubFees, kind: ApplicationKind | "NEW" | "REINSTATE") {
  if (kind !== "NEW") return 0;
  return club.registrationFeeAmount && club.registrationFeeAmount > 0 ? club.registrationFeeAmount : 0;
}

export function chargeAmount(club: ClubFees, feePeriod: FeePeriod, kind: ApplicationKind | "NEW" | "REINSTATE") {
  return tenureFee(club, feePeriod) + registrationFee(club, kind);
}

export function offeredPeriods(club: ClubFees): FeePeriod[] {
  const periods: FeePeriod[] = ["ANNUAL"];
  if (club.halfYearFeeAmount != null) periods.unshift("HALF_YEAR");
  if (club.quarterlyFeeAmount != null) periods.unshift("QUARTERLY");
  return periods;
}
