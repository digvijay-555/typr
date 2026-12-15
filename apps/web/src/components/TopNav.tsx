"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { History, Keyboard, LogOut, Trophy, User, Users } from "lucide-react";
import { useState } from "react";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/", label: "Single Player", icon: Keyboard },
  { href: "/compete", label: "Multiplayer", icon: Users },
  { href: "/history", label: "History", icon: History },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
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
    <header className="bg-transparent">
      <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="bg-gradient-to-r from-neon-cyan via-neon-green to-neon-cyan bg-clip-text font-mono text-2xl font-extrabold tracking-[0.22em] text-transparent drop-shadow-[0_0_14px_rgba(0,229,255,0.4)] transition-opacity hover:opacity-90 sm:text-3xl"
          >
            TYPR
          </Link>

          <nav aria-label="Main navigation" className="flex items-center gap-2 sm:gap-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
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
                  title={item.label}
                  className={`inline-flex items-center gap-2 rounded-sm px-3 py-2 text-[15px] font-medium transition-colors ${
                    active
                      ? "text-neon-cyan"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {user && (
          <div className="flex items-center gap-4">
            <Link
              href="/profile"
              title="Profile"
              className={`inline-flex items-center gap-2 rounded-sm px-3 py-2 text-[15px] font-medium transition-colors ${
                pathname.startsWith("/profile")
                  ? "text-neon-cyan"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              <User className="h-[18px] w-[18px] text-neon-cyan" aria-hidden="true" />
              <span className="font-mono text-sm">{user.username}</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              title="Sign out"
              className="inline-flex items-center gap-2 rounded-sm px-3 py-2 text-sm font-medium text-text-muted transition-colors hover:text-danger disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">{signingOut ? "Signing out…" : "Sign out"}</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
