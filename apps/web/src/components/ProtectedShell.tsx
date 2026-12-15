"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { TopNav } from "./TopNav";

export function ProtectedShell({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      const target = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
      router.replace(`/login${target}`);
    }
  }, [loading, user, pathname, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen flex-col bg-bg">
        <div className="h-14 border-b border-border bg-surface" />
        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-6">
          <div className="rounded-md border border-border bg-surface px-6 py-4 font-mono text-xs text-text-secondary">
            Verifying session…
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <TopNav />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 pb-6 pt-3">{children}</main>
    </div>
  );
}
