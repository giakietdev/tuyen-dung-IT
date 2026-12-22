"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellRing, Loader2 } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { toggleCompanyFollowAction } from "@/features/candidate/engagement/actions";
import { cn } from "@/lib/utils";

export interface FollowCompanyButtonProps {
  organizationId: string;
  companySlug: string;
  initialFollowing: boolean;
  isSignedIn: boolean;
  className?: string;
}

export function FollowCompanyButton({
  organizationId,
  companySlug,
  initialFollowing,
  isSignedIn,
  className,
}: FollowCompanyButtonProps) {
  const t = useT();
  const router = useRouter();
  const [following, setFollowing] = React.useState(initialFollowing);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  if (!isSignedIn) {
    const signInHref = `/auth/sign-in?next=${encodeURIComponent(`/companies/${companySlug}`)}`;
    return (
      <Link
        href={signInHref}
        className={cn(buttonVariants({ variant: "outline", size: "default" }), "min-h-[40px]", className)}
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("engagement.followAction")}</span>
      </Link>
    );
  }

  function handleToggle() {
    setErrorMessage(null);
    const previous = following;
    setFollowing(!previous);

    startTransition(async () => {
      const result = await toggleCompanyFollowAction(organizationId);
      if (!result.ok) {
        setFollowing(previous);
        setErrorMessage(result.error);
        return;
      }
      setFollowing(result.data.following);
      router.refresh();
    });
  }

  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
      <Button
        type="button"
        variant={following ? "secondary" : "outline"}
        size="default"
        onClick={handleToggle}
        disabled={isPending}
        aria-pressed={following}
        className={cn(
          "min-h-[40px]",
          following &&
            "border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)]/80",
        )}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
        ) : following ? (
          <BellRing className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{following ? t("engagement.followingAction") : t("engagement.followAction")}</span>
      </Button>
      {errorMessage ? (
        <p role="alert" className="text-xs text-[var(--status-danger-text)]">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
