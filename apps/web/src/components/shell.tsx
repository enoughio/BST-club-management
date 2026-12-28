"use client";

import { Bell, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDashboardBus } from "@/components/dashboard-bus";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { homeFor, type SessionUser } from "@/lib/types";

export type { NavItem };

export function Guard({ allow, children }: { allow: (user: SessionUser) => boolean; children: React.ReactNode }) {
  const { user, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!allow(user)) router.replace(homeFor(user));
  }, [allow, loading, router, user]);
  if (loading || !user || !allow(user)) return <p className="p-6 text-muted-foreground">Loading…</p>;
  return <>{children}</>;
}

/**
 * Three independent panels side by side on desktop, stacked on mobile.
 * Each panel scrolls on its own; they talk only through the dashboard bus.
 *
 *   [ Sidebar 240px ] [ Main content, flexible ] [ Activity rail 320px, optional ]
 */
export function AppFrame({
  title,
  items,
  primaryCount = 4,
  rail,
  onAlerts,
  alertsOpen = false,
  nav = "tabs",
  theme,
  children,
}: {
  title: string;
  items: NavItem[];
  primaryCount?: number;
  rail?: React.ReactNode;
  onAlerts?: () => void;
  alertsOpen?: boolean;
  nav?: "tabs" | "drawer";
  theme?: "member" | "admin" | "super";
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, refresh } = useSession();
  const { alertCount } = useDashboardBus();
  const [notesOpen, setNotesOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const fitViewport = pathname === "/hq/curriculum";
  const themeClass = theme === "member" ? "member-theme" : theme === "admin" ? "admin-theme" : theme === "super" ? "super-theme" : "";
  const roleLabel = theme === "admin" ? "Club Admin" : theme === "super" ? "Super Admin" : null;
  const [notes, setNotes] = useState<{ id: string; title: string; body: string; readAt: string | null; link: string | null }[]>([]);

  useEffect(() => {
    if (!themeClass) return;
    document.body.classList.add(themeClass);
    return () => document.body.classList.remove(themeClass);
  }, [themeClass]);

  useEffect(() => {
    api<{ notifications: typeof notes }>("/notifications")
      .then((data) => setNotes(data.notifications))
      .catch(() => undefined);
  }, [pathname]);

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    await refresh();
    router.push("/login");
  }

  return (
    <div className={`flex min-h-screen flex-col md:h-screen md:flex-row md:overflow-hidden ${themeClass}`}>
      <div className="w-full flex-none md:h-full md:w-60 md:overflow-y-auto">
        <Sidebar title={title} items={items} primaryCount={primaryCount} mobile={nav} menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} onLogout={() => void logout()} badge={roleLabel} />
      </div>

      <div className={`flex min-w-0 flex-grow flex-col md:h-full ${fitViewport ? "md:min-h-0 md:overflow-hidden" : ""} ${nav === "drawer" ? "" : "pb-24 md:pb-0"}`}>
        <header className={`sticky top-0 z-30 flex flex-none items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur md:static ${roleLabel ? "border-primary/30 bg-primary/5" : "bg-background/95"}`}>
          <div className="flex min-w-0 items-center gap-2">
            {nav === "drawer" && (
              <Button variant="outline" size="icon" className="md:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
                <Menu className="h-4 w-4" />
              </Button>
            )}
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-serif text-lg leading-none">
                {title}
                {roleLabel && <span className="rounded-full bg-primary px-2 py-0.5 font-sans text-[11px] font-medium tracking-normal text-primary-foreground">{roleLabel}</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{user?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <RoleSwitch />
            {onAlerts && (
              <Button
                variant={alertsOpen ? "default" : "outline"}
                size="sm"
                id="activity-alerts-toggle"
                className="relative z-40"
                aria-expanded={alertsOpen}
                aria-controls="club-activity-alerts"
                onClick={onAlerts}
              >
                <Bell className="h-4 w-4" />
                Activity and alerts
                {alertCount > 0 && <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden />}
              </Button>
            )}
            <Button variant="outline" size="icon" aria-label="Notifications" onClick={() => setNotesOpen(true)}>
              <Bell className="h-4 w-4" />
            </Button>
          </div>
        </header>
        <main className={fitViewport ? "flex w-full flex-col px-4 py-5 md:min-h-0 md:flex-1 md:overflow-hidden md:px-6 md:py-0" : "w-full flex-grow px-4 py-5 md:overflow-y-auto md:px-6"}>{children}</main>
      </div>

      {rail && <aside className="hidden w-80 flex-none border-l bg-card lg:block lg:h-full lg:overflow-y-auto">{rail}</aside>}

      <Sheet open={notesOpen} onOpenChange={setNotesOpen} title="Notifications">
        <div className="flex flex-col gap-3">
          {notes.length === 0 && <p className="text-sm text-muted-foreground">No notifications yet.</p>}
          {notes.map((note) => (
            <button
              key={note.id}
              className="rounded-lg border p-3 text-left"
              onClick={() => {
                void api(`/notifications/${note.id}/read`, { method: "POST" });
                if (note.link) router.push(note.link);
                setNotesOpen(false);
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{note.title}</p>
                {!note.readAt && <Badge>New</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">{note.body}</p>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

function RoleSwitch() {
  const pathname = usePathname();
  const { user } = useSession();
  if (!user || user.role === "SUPER_ADMIN") return null;
  const adminClub = user.adminClubs[0];
  const officerClub = user.offices[0];
  const links = [
    { href: "/me", label: "Member", show: true, active: pathname.startsWith("/me") && !pathname.startsWith("/me/officer") },
    officerClub ? { href: `/club/${officerClub.clubId}/officer`, label: "Committee", show: true, active: pathname.includes("/officer") } : null,
    adminClub ? { href: `/club/${adminClub.clubId}`, label: "Club Admin", show: true, active: pathname.startsWith(`/club/${adminClub.clubId}`) && !pathname.includes("/officer") } : null,
  ].filter((item): item is { href: string; label: string; show: boolean; active: boolean } => Boolean(item));
  if (links.length < 2) return null;
  return (
    <div className="hidden items-center gap-1 rounded-md border bg-card p-0.5 sm:flex">
      {links.map((link) => (
        <Link key={link.href} href={link.href} className={`rounded px-2 py-1 text-xs ${link.active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
          {link.label}
        </Link>
      ))}
    </div>
  );
}

export function PageIntro({ title, lede, actions }: { title: string; lede?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="font-serif text-3xl tracking-tight">{title}</h1>
        {lede && <p className="mt-1 text-muted-foreground">{lede}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
