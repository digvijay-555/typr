"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ProtectedShell } from "@/components/ProtectedShell";

function PracticeRedirectContent() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/");
  }, [router]);

  return (
    <div className="rounded-md border border-border bg-surface p-8 font-mono text-xs text-text-secondary">
      Opening Single Player home…
    </div>
  );
}

export default function PracticeRedirectPage() {
  return (
    <ProtectedShell>
      <PracticeRedirectContent />
    </ProtectedShell>
  );
}
