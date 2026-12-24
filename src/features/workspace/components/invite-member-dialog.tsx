"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Copy, Loader2, Send, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inviteOrgMemberAction } from "@/features/workspace/actions";
import {
  INVITABLE_ORG_ROLES,
  inviteOrgMemberSchema,
  type InvitableOrgRole,
} from "@/features/workspace/schemas";
import { useT } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";

export interface InviteMemberDialogProps {
  orgSlug: string;
  orgName: string;
}

const ROLE_OPTIONS: ReadonlyArray<{
  value: InvitableOrgRole;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
}> = [
  {
    value: "company_admin",
    labelKey: "workspace.roles.company_admin",
    descriptionKey: "wsFull.inviteMember.roleDescCompanyAdmin",
  },
  {
    value: "recruiter",
    labelKey: "workspace.roles.recruiter",
    descriptionKey: "wsFull.inviteMember.roleDescRecruiter",
  },
  {
    value: "hiring_manager",
    labelKey: "workspace.roles.hiring_manager",
    descriptionKey: "wsFull.inviteMember.roleDescHiringManager",
  },
];

export function InviteMemberDialog({ orgSlug, orgName }: InviteMemberDialogProps) {
  const t = useT();
  const router = useRouter();
  const emailId = React.useId();
  const roleId = React.useId();

  const [open, setOpen] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<InvitableOrgRole>("recruiter");
  const [error, setError] = React.useState<string | null>(null);
  const [createdAcceptPath, setCreatedAcceptPath] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [isPending, setIsPending] = React.useState(false);

  function resetDialogState() {
    setEmail("");
    setRole("recruiter");
    setError(null);
    setCreatedAcceptPath(null);
    setCopied(false);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = inviteOrgMemberSchema.safeParse({ orgSlug, email, role });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("wsFull.inviteMember.invalidInviteError"));
      return;
    }

    setIsPending(true);
    try {
      const result = await inviteOrgMemberAction(parsed.data);
      if (!result.ok) {
        setError(result.error);
        toast.error(result.error);
        return;
      }

      setCreatedAcceptPath(result.acceptPath);
      setEmail("");
      toast.success(t("wsFull.inviteMember.sentSuccessToast", { email: parsed.data.email }));
      router.refresh();
    } catch {
      const message = t("wsFull.inviteMember.sendError");
      setError(message);
      toast.error(message);
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopyLink(acceptPath: string) {
    try {
      const fullUrl =
        typeof window !== "undefined" ? `${window.location.origin}${acceptPath}` : acceptPath;
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.success(t("wsFull.inviteMember.copySuccessToast"));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("wsFull.inviteMember.copyErrorToast"));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          resetDialogState();
        }
      }}
    >
      <DialogTrigger className={buttonVariants({ variant: "default", size: "sm" })}>
        <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("wsFull.inviteMember.triggerButton")}</span>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("wsFull.inviteMember.dialogTitle", { orgName })}</DialogTitle>
          <DialogDescription>
            {t("wsFull.inviteMember.dialogDescription")}
          </DialogDescription>
        </DialogHeader>

        {createdAcceptPath ? (
          <div className="mt-4 flex flex-col gap-4">
            <div className="rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] p-3.5 text-sm text-[var(--status-success-text)]">
              <p className="font-semibold">{t("wsFull.inviteMember.createdTitle")}</p>
              <p className="mt-1 text-xs">
                {t("wsFull.inviteMember.createdHint")}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <code
                  data-testid="invite-accept-path"
                  className="flex-1 truncate rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                >
                  {createdAcceptPath}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopyLink(createdAcceptPath)}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[var(--status-success)]" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>{copied ? t("wsFull.common.copied") : t("wsFull.common.copy")}</span>
                </Button>
              </div>
            </div>

            <DialogFooter className="mt-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreatedAcceptPath(null)}
              >
                {t("wsFull.inviteMember.inviteAnotherButton")}
              </Button>
              <Button type="button" onClick={() => setOpen(false)}>
                {t("wsFull.common.done")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-4 flex flex-col gap-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={emailId}>{t("wsFull.inviteMember.emailLabel")}</Label>
              <Input
                id={emailId}
                name="email"
                type="email"
                spellCheck={false}
                required
                placeholder={t("wsFull.inviteMember.emailPlaceholder")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={roleId}>{t("wsFull.inviteMember.roleLabel")}</Label>
              <select
                id={roleId}
                name="role"
                value={role}
                onChange={(event) => {
                  const val = event.target.value as InvitableOrgRole;
                  if (INVITABLE_ORG_ROLES.includes(val)) {
                    setRole(val);
                  }
                }}
                className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-[var(--text-muted)]">
                {t(
                  ROLE_OPTIONS.find((item) => item.value === role)?.descriptionKey ??
                    "wsFull.inviteMember.roleDescRecruiter"
                )}
              </p>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{isPending ? t("common.loading") : t("wsFull.inviteMember.submitButton")}</span>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
