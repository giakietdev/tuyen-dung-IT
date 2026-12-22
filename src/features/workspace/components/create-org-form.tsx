"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOrganizationAction } from "@/features/workspace/actions";
import { createOrganizationSchema, slugifyOrgName } from "@/features/workspace/schemas";
import { useT } from "@/components/i18n/locale-provider";

type FieldKey = "name" | "slug" | "websiteUrl";
type FieldErrors = Partial<Record<FieldKey, string>>;

export function CreateOrgForm() {
  const t = useT();
  const router = useRouter();
  const nameId = React.useId();
  const slugId = React.useId();
  const websiteId = React.useId();

  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugEditedManually, setSlugEditedManually] = React.useState(false);
  const [websiteUrl, setWebsiteUrl] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isPending, setIsPending] = React.useState(false);

  function handleNameChange(value: string) {
    setName(value);
    if (!slugEditedManually) {
      setSlug(slugifyOrgName(value));
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = createOrganizationSchema.safeParse({
      name,
      slug,
      websiteUrl,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "slug" || key === "websiteUrl") {
          nextErrors[key] ??= issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsPending(true);
    try {
      const result = await createOrganizationAction(parsed.data);
      if (!result.ok) {
        setFormError(result.error);
        toast.error(result.error);
        return;
      }

      toast.success(`Đã tạo workspace cho ${result.orgName}.`);
      router.push(`/workspace/${result.orgSlug}`);
      router.refresh();
    } catch {
      const message = "Không thể tạo không gian công ty lúc này.";
      setFormError(message);
      toast.error(message);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nameId}>Tên công ty</Label>
        <Input
          id={nameId}
          name="name"
          type="text"
          required
          placeholder="VD: TechViet Labs"
          value={name}
          onChange={(event) => handleNameChange(event.target.value)}
          aria-invalid={fieldErrors.name ? "true" : "false"}
        />
        {fieldErrors.name ? (
          <p className="text-xs text-[var(--status-danger)]">{fieldErrors.name}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={slugId}>Đường dẫn Workspace (URL Slug)</Label>
        <div className="flex items-center gap-2">
          <span className="shrink-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--text-muted)]">
            /workspace/
          </span>
          <Input
            id={slugId}
            name="slug"
            type="text"
            spellCheck={false}
            required
            placeholder="techviet-labs"
            value={slug}
            onChange={(event) => {
              setSlugEditedManually(true);
              setSlug(event.target.value.toLowerCase());
            }}
            aria-invalid={fieldErrors.slug ? "true" : "false"}
            className="font-mono text-sm"
          />
        </div>
        {fieldErrors.slug ? (
          <p className="text-xs text-[var(--status-danger)]">{fieldErrors.slug}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={websiteId}>Website công ty (không bắt buộc)</Label>
        <Input
          id={websiteId}
          name="websiteUrl"
          type="url"
          spellCheck={false}
          placeholder="https://techviet.vn"
          value={websiteUrl}
          onChange={(event) => setWebsiteUrl(event.target.value)}
          aria-invalid={fieldErrors.websiteUrl ? "true" : "false"}
        />
        {fieldErrors.websiteUrl ? (
          <p className="text-xs text-[var(--status-danger)]">{fieldErrors.websiteUrl}</p>
        ) : null}
      </div>

      <div className="pt-1">
        <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isPending ? t("common.loading") : t("workspace.createOrganization")}</span>
        </Button>
      </div>

      <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Building2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>Bạn sẽ là Chủ sở hữu (Owner) và có thể mời thêm HR Recruiter / Hiring Manager.</span>
      </p>
    </form>
  );
}
