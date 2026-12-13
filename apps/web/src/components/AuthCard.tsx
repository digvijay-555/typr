import Link from "next/link";
import type { ReactNode } from "react";

export function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12">
      <div className="mb-8 flex items-center gap-3">
        <Link
          href="/"
          className="font-mono text-xl font-bold tracking-widest text-neon-cyan"
        >
          TYPR
        </Link>
      </div>

      <section className="w-full max-w-md rounded-md border border-border bg-surface p-8">
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">{title}</h1>
        <p className="mt-1.5 text-sm text-text-secondary">{subtitle}</p>
        <div className="mt-6">{children}</div>
        <div className="mt-6 border-t border-border pt-4 text-sm text-text-secondary">
          {footer}
        </div>
      </section>
    </main>
  );
}
