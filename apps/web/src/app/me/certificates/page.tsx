"use client";

import { useEffect, useState } from "react";
import { CertificateCard, type CertificateView } from "@/components/certificate-card";
import { PageIntro } from "@/components/shell";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function CertificatesPage() {
  const [certificates, setCertificates] = useState<CertificateView[]>([]);
  const [completions, setCompletions] = useState<{ id: string; completedAt: string; level: { name: string; number: number } }[]>([]);
  useEffect(() => {
    api<{ certificates: CertificateView[]; completions?: { id: string; completedAt: string; level: { name: string; number: number } }[] }>("/me/progress")
      .then((data) => {
        setCertificates(data.certificates);
        setCompletions(data.completions || []);
      })
      .catch(() => undefined);
  }, []);
  return (
    <div>
      <PageIntro title="Certificates" lede="Approvals from your evaluators, newest first." />
      {completions.length > 0 && (
        <div className="mb-4 flex flex-col gap-2">
          {completions.map((row) => (
            <Card key={row.id} className="p-4">
              <p className="font-medium">Level {row.level.number}: {row.level.name}</p>
              <p className="text-sm text-muted-foreground">Completed {new Date(row.completedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
            </Card>
          ))}
        </div>
      )}
      {certificates.length === 0 && completions.length === 0 && <Card className="p-4 text-sm text-muted-foreground">No certificates yet. Finish the project you are on and ask your evaluator to approve it.</Card>}
      <div className="flex flex-col gap-3">
        {certificates.map((certificate) => <CertificateCard key={certificate.id} certificate={certificate} />)}
      </div>
    </div>
  );
}
