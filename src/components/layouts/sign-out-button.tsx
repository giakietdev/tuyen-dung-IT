"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface SignOutButtonProps {
  className?: string;
  compact?: boolean;
}

export function SignOutButton({ className, compact = false }: SignOutButtonProps) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    try {
      const { authClient } = await import("@/lib/auth-client");
      await authClient.signOut();
    } catch {
      setPending(false);
      toast.error(t("common.signOutError"));
      return;
    }
    router.push("/auth/sign-in");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      aria-label={t("common.signOut")}
      className={cn(
        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--status-danger)]/30 hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)] disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
    >
      <LogOut className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className={compact ? "hidden sm:inline" : undefined}>{t("common.signOut")}</span>
    </button>
  );
}
