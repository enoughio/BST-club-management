"use client";

import { useParams } from "next/navigation";
import { AppFrame, Guard } from "@/components/shell";
import { useSession } from "@/lib/session";

export default function OfficerLayout({ children }: { children: React.ReactNode }) {
  const clubId = String(useParams().clubId);
  const { user } = useSession();
  const items = [
    { href: "/me", label: "Dashboard" },
    { href: `/club/${clubId}/officer`, label: "Meetings" },
    { href: `/club/${clubId}/officer/members`, label: "Roster" },
    { href: `/club/${clubId}/officer/activity`, label: "Activity" },
    ...(user?.adminClubs.some((club) => club.clubId === clubId) ? [{ href: `/club/${clubId}`, label: "Club Admin" }] : []),
  ];
  return (
    <Guard allow={(me) => me.offices.some((office) => office.clubId === clubId) || me.adminClubs.some((club) => club.clubId === clubId)}>
      <AppFrame title="My club" items={items} primaryCount={4} theme="member">{children}</AppFrame>
    </Guard>
  );
}
