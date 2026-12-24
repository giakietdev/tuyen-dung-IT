"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, CheckCircle2, Info, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOrganizationAction } from "@/features/workspace/actions";
import { createOrganizationSchema, slugifyOrgName } from "@/features/workspace/schemas";
import { lookupBusinessTaxCodeAction } from "@/features/workspace/vietqr-actions";
import type { VietQrBusinessInfo } from "@/features/workspace/vietqr-lookup";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import { formatCityLabel } from "@/lib/locations";

type FieldKey = "name" | "slug" | "websiteUrl" | "taxCode";
type FieldErrors = Partial<Record<FieldKey, string>>;

const VN_TAX_CODE_RE = /^\d{10}(?:-\d{3})?$/;

export function CreateOrgForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const taxCodeId = React.useId();
  const nameId = React.useId();
  const slugId = React.useId();
  const websiteId = React.useId();

  const [taxCode, setTaxCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugEditedManually, setSlugEditedManually] = React.useState(false);
  const [websiteUrl, setWebsiteUrl] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [citySlug, setCitySlug] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isPending, setIsPending] = React.useState(false);
  const [isLookingUpMst, setIsLookingUpMst] = React.useState(false);
  const [vietQrPreview, setVietQrPreview] = React.useState<VietQrBusinessInfo | null>(null);
  const [vietQrNotice, setVietQrNotice] = React.useState<string | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    if (!slugEditedManually) {
      setSlug(slugifyOrgName(value));
    }
  }

  async function handleLookupTaxCode() {
    setVietQrNotice(null);
    setVietQrPreview(null);
    const normalized = taxCode.replace(/\s+/g, "").trim();
    if (!VN_TAX_CODE_RE.test(normalized)) {
      setFieldErrors((prev) => ({ ...prev, taxCode: t("vietqr.taxCodeInvalidError") }));
      return;
    }

    setFieldErrors((prev) => ({ ...prev, taxCode: undefined }));
    setIsLookingUpMst(true);
    try {
      const response = await lookupBusinessTaxCodeAction({ taxCode: normalized });
      if (!response.ok) {
        if (response.code === "RATE_LIMITED") {
          setVietQrNotice(t("vietqr.rateLimitedMessage"));
        } else if (response.code === "INVALID_TAX_CODE") {
          setFieldErrors((prev) => ({ ...prev, taxCode: t("vietqr.taxCodeInvalidError") }));
        } else {
          setVietQrNotice(t("vietqr.unavailableMessage"));
        }
        return;
      }

      if (response.result.status === "found") {
        setVietQrPreview(response.result.business);
      } else if (response.result.status === "not_found") {
        setVietQrNotice(t("vietqr.notFoundMessage"));
      } else {
        setVietQrNotice(t("vietqr.unavailableMessage"));
      }
    } catch {
      setVietQrNotice(t("vietqr.unavailableMessage"));
    } finally {
      setIsLookingUpMst(false);
    }
  }

  function handleApplyVietQr() {
    if (!vietQrPreview) {
      return;
    }
    const nextName = vietQrPreview.legalName.slice(0, 120);
    setName(nextName);
    if (!slugEditedManually) {
      setSlug(slugifyOrgName(nextName));
    }
    if (vietQrPreview.address) {
      setAddress(vietQrPreview.address.slice(0, 240));
    }
    if (vietQrPreview.inferredCitySlug) {
      setCitySlug(vietQrPreview.inferredCitySlug);
    }
    setTaxCode(vietQrPreview.taxCode);
    setVietQrPreview(null);
    toast.success(t("vietqr.appliedToast"));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = createOrganizationSchema.safeParse({
      name,
      slug,
      websiteUrl,
      taxCode: taxCode || undefined,
      address: address || undefined,
      citySlug: citySlug || undefined,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "slug" || key === "websiteUrl" || key === "taxCode") {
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

      toast.success(t("wsFull.createOrg.createdSuccessToast", { orgName: result.orgName }));
      router.push(`/workspace/${result.orgSlug}`);
      router.refresh();
    } catch {
      const message = t("wsFull.createOrg.createError");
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
        <Label htmlFor={taxCodeId}>{t("vietqr.taxCodeOptionalLabel")}</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={taxCodeId}
            name="taxCode"
            type="text"
            spellCheck={false}
            placeholder={t("vietqr.taxCodePlaceholder")}
            value={taxCode}
            onChange={(event) => {
              setTaxCode(event.target.value);
              setFieldErrors((prev) => ({ ...prev, taxCode: undefined }));
              setVietQrNotice(null);
            }}
            aria-invalid={fieldErrors.taxCode ? "true" : "false"}
            className="font-mono tabular-nums"
          />
          <Button
            type="button"
            variant="outline"
            disabled={isLookingUpMst || taxCode.trim().length === 0}
            onClick={() => void handleLookupTaxCode()}
            className="shrink-0"
          >
            {isLookingUpMst ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{isLookingUpMst ? t("vietqr.lookingUp") : t("vietqr.lookupButton")}</span>
          </Button>
        </div>
        {fieldErrors.taxCode ? (
          <p className="text-xs text-[var(--status-danger)]">{fieldErrors.taxCode}</p>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">{t("vietqr.failOpenHint")}</p>
        )}

        {vietQrNotice ? (
          <div
            role="status"
            className="mt-1 flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{vietQrNotice}</span>
          </div>
        ) : null}

        {vietQrPreview ? (
          <div
            role="region"
            aria-label={t("vietqr.foundBannerTitle")}
            className="mt-1 rounded-xl border border-[var(--accent-sky)]/30 bg-[var(--accent-sky-soft)]/50 p-3.5 text-xs"
          >
            <div className="flex items-center gap-1.5 font-semibold text-[var(--accent-sky-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("vietqr.foundBannerTitle")}</span>
            </div>
            <dl className="mt-2 space-y-1 text-[var(--text-secondary)]">
              <div>
                <dt className="inline font-medium text-[var(--text-primary)]">
                  {t("vietqr.foundLegalNameLabel")}{" "}
                </dt>
                <dd className="inline">{vietQrPreview.legalName}</dd>
              </div>
              {vietQrPreview.shortName ? (
                <div>
                  <dt className="inline font-medium text-[var(--text-primary)]">
                    {t("vietqr.foundShortNameLabel")}{" "}
                  </dt>
                  <dd className="inline">{vietQrPreview.shortName}</dd>
                </div>
              ) : null}
              {vietQrPreview.address ? (
                <div>
                  <dt className="inline font-medium text-[var(--text-primary)]">
                    {t("vietqr.foundAddressLabel")}{" "}
                  </dt>
                  <dd className="inline">{vietQrPreview.address}</dd>
                </div>
              ) : null}
              {vietQrPreview.inferredCitySlug ? (
                <div>
                  <dt className="inline font-medium text-[var(--text-primary)]">
                    {t("vietqr.foundCityLabel")}{" "}
                  </dt>
                  <dd className="inline">
                    {formatCityLabel(vietQrPreview.inferredCitySlug, locale)}
                  </dd>
                </div>
              ) : null}
              {vietQrPreview.statusText ? (
                <div>
                  <dt className="inline font-medium text-[var(--text-primary)]">
                    {t("vietqr.foundStatusLabel")}{" "}
                  </dt>
                  <dd className="inline">{vietQrPreview.statusText}</dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={handleApplyVietQr}>
                {t("vietqr.applyButton")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setVietQrPreview(null)}
              >
                {t("vietqr.dismissButton")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nameId}>{t("wsFull.createOrg.companyNameLabel")}</Label>
        <Input
          id={nameId}
          name="name"
          type="text"
          required
          placeholder={t("wsFull.createOrg.companyNamePlaceholder")}
          value={name}
          onChange={(event) => handleNameChange(event.target.value)}
          aria-invalid={fieldErrors.name ? "true" : "false"}
        />
        {fieldErrors.name ? (
          <p className="text-xs text-[var(--status-danger)]">{fieldErrors.name}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={slugId}>{t("wsFull.createOrg.slugLabel")}</Label>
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
        <Label htmlFor={websiteId}>{t("wsFull.createOrg.websiteLabel")}</Label>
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
        <span>{t("wsFull.createOrg.ownerHint")}</span>
      </p>
    </form>
  );
}
