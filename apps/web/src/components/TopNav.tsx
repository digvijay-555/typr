"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, User as UserIcon } from "lucide-react";
import { useState } from "react";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/", label: "Single Player" },
  { href: "/compete", label: "Compete" },
  { href: "/history", label: "History" },
  { href: "/leaderboard", label: "Leaderboard" },
];

export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      router.replace("/login");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="font-mono text-base font-bold tracking-widest text-neon-cyan transition-opacity hover:opacity-90"
          >
            TYPR
          </Link>

          <nav aria-label="Main navigation" className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/" || pathname.startsWith("/practice")
                  : item.href === "/compete"
                    ? pathname.startsWith("/compete") || pathname.startsWith("/rooms")
                    : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-sm px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-surface-raised text-text-primary border border-border"
                      : "text-text-secondary hover:text-text-primary hover:bg-surface-raised/60"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {user && (
          <div className="flex items-center gap-3">
            <Link
              href="/profile"
              className={`flex items-center gap-2 rounded-sm border px-3 py-1.5 text-sm transition-colors ${
                pathname.startsWith("/profile")
                  ? "border-neon-cyan/50 bg-surface-raised text-text-primary"
                  : "border-border bg-surface-raised text-text-secondary hover:border-neon-cyan/40 hover:text-text-primary"
              }`}
            >
              <UserIcon className="h-3.5 w-3.5 text-neon-cyan" aria-hidden="true" />
              <span className="font-mono text-xs text-text-primary">{user.username}</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="flex items-center gap-1.5 rounded-sm border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-danger/60 hover:text-danger disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? "Signing out…" : "Sign out"}</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
