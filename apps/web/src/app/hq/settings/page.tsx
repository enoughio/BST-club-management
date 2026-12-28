"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Field, PageIntro } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import { titleCase } from "@/lib/format";
import { AGENDA_ROLES } from "@/lib/types";

type Settings = {
  name: string;
  primaryColor: string;
  defaultFeeAmount: number;
  defaultCurrency: string;
  supportEmail: string | null;
  requireGuideFile?: boolean;
  roleTimeLimits?: Record<string, number>;
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    api<{ settings: Settings }>("/settings")
      .then((data) => setSettings({ ...data.settings, defaultFeeAmount: data.settings.defaultFeeAmount / 100 }))
      .catch(() => undefined);
  }, []);
  if (!settings) return <p>Loading…</p>;

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => {
      event.preventDefault();
      api("/settings", { method: "PATCH", body: JSON.stringify({ ...settings, defaultFeeAmount: Math.round(Number(settings.defaultFeeAmount) * 100) }) })
        .then(() => toast.success("Settings saved"))
        .catch((error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not save"));
    }}>
      <PageIntro title="Organization" lede="Branding, the default fee, and how long each meeting role gets on stage." />
      <Field label="Name"><Input value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} /></Field>
      <Field label="Primary color"><Input value={settings.primaryColor} onChange={(event) => setSettings({ ...settings, primaryColor: event.target.value })} /></Field>
      <Field label="Default fee (rupees)"><Input value={settings.defaultFeeAmount} onChange={(event) => setSettings({ ...settings, defaultFeeAmount: Number(event.target.value) })} /></Field>
      <Field label="Currency"><Input value={settings.defaultCurrency} onChange={(event) => setSettings({ ...settings, defaultCurrency: event.target.value })} /></Field>
      <Field label="Support email"><Input value={settings.supportEmail || ""} onChange={(event) => setSettings({ ...settings, supportEmail: event.target.value })} /></Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={settings.requireGuideFile !== false} onChange={(event) => setSettings({ ...settings, requireGuideFile: event.target.checked })} />
        <span>Require a guide file on every project before the curriculum can be published.</span>
      </label>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="font-serif text-xl">Role time limits</h2>
        <p className="mt-1 text-sm text-muted-foreground">Minutes each meeting role gets on stage. New agenda items start with these times.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {AGENDA_ROLES.map((role) => (
            <Field key={role} label={titleCase(role)}>
              <Input
                type="number"
                min={1}
                max={120}
                value={settings.roleTimeLimits?.[role] ?? ""}
                onChange={(event) => setSettings({
                  ...settings,
                  roleTimeLimits: { ...(settings.roleTimeLimits || {}), [role]: Number(event.target.value) },
                })}
              />
            </Field>
          ))}
        </div>
      </section>
      <Button type="submit">Save</Button>
    </form>
  );
}
