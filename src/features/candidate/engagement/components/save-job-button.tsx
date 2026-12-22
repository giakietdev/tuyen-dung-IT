"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkCheck, Loader2 } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { toggleSavedJobAction } from "@/features/candidate/engagement/actions";
import { cn } from "@/lib/utils";

export interface SaveJobButtonProps {
  jobId: string;
  initialSaved: boolean;
  isSignedIn: boolean;
  returnPath?: string;
  variant?: "default" | "compact";
  className?: string;
}

export function SaveJobButton({
  jobId,
  initialSaved,
  isSignedIn,
  returnPath = "/search",
  variant = "default",
  className,
}: SaveJobButtonProps) {
  const t = useT();
  const router = useRouter();
  const [saved, setSaved] = React.useState(initialSaved);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  if (!isSignedIn) {
    const signInHref = `/auth/sign-in?next=${encodeURIComponent(returnPath)}`;
    return (
      <Link
        href={signInHref}
        className={cn(
          buttonVariants({ variant: "outline", size: variant === "compact" ? "sm" : "default" }),
          "min-h-[40px]",
          className,
        )}
      >
        <Bookmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("engagement.saveAction")}</span>
      </Link>
    );
  }

  function handleToggle() {
    setErrorMessage(null);
    const previous = saved;
    setSaved(!previous);

    startTransition(async () => {
      const result = await toggleSavedJobAction(jobId);
      if (!result.ok) {
        setSaved(previous);
        setErrorMessage(result.error);
        return;
      }
      setSaved(result.data.saved);
      router.refresh();
    });
  }

  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
      <Button
        type="button"
        variant={saved ? "secondary" : "outline"}
        size={variant === "compact" ? "sm" : "default"}
        onClick={handleToggle}
        disabled={isPending}
        aria-pressed={saved}
        aria-label={saved ? t("engagement.unsaveAction") : t("engagement.saveAction")}
        className={cn(
          "min-h-[40px]",
          saved &&
            "border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)]/80",
        )}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
        ) : saved ? (
          <BookmarkCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Bookmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{saved ? t("engagement.unsaveAction") : t("engagement.saveAction")}</span>
      </Button>
      {errorMessage ? (
        <p role="alert" className="text-xs text-[var(--status-danger-text)]">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
