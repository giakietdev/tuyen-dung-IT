"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  ImageUp,
  Info,
  Loader2,
  Save,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { CompanyMapCard } from "@/components/companies/company-map-card";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  COMPANY_MODELS,
  COMPANY_SIZES,
  type CompanyModel,
  type CompanySize,
  type OrgVerificationStatus,
} from "@/db/schema/workspace";
import {
  htmlToEditableMarkdown,
  plainTextToSafeHtml,
  RichTextToolbarTextarea,
} from "@/features/workspace/components/rich-text-toolbar-textarea";
import {
  submitOrgForVerificationAction,
  updateCompanyProfileAction,
} from "@/features/workspace/verification/actions";
import { lookupBusinessTaxCodeAction } from "@/features/workspace/vietqr-actions";
import type { VietQrBusinessInfo } from "@/features/workspace/vietqr-lookup";
import { MAX_COMPANY_LOGO_SIZE_BYTES } from "@/lib/constants";
import { resolveCompanyMapLocation, validateGoogleMapsInput } from "@/lib/google-maps";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel, VN_LOCATIONS } from "@/lib/locations";

export interface CompanySettingsInitialData {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  websiteUrl: string | null;
  citySlug: string | null;
  address: string | null;
  googleMapsUrl: string | null;
  companyModel: CompanyModel | null;
  companySize: CompanySize | null;
  workingTime: string | null;
  overtimePolicy: string | null;
  taxCode: string | null;
  descriptionHtml: string | null;
  verificationStatus: OrgVerificationStatus;
}

export interface CompanySettingsFormProps {
  orgSlug: string;
  organization: CompanySettingsInitialData;
}

const VERIFICATION_LABEL_KEYS: Record<OrgVerificationStatus, MessageKey> = {
  unverified: "verification.statuses.unverified",
  pending: "verification.statuses.pending",
  verified: "verification.statuses.verified",
  rejected: "verification.statuses.rejected",
  suspended: "verification.statuses.suspended",
};

const VERIFICATION_BADGE_VARIANT: Record<OrgVerificationStatus, BadgeProps["variant"]> = {
  unverified: "outline",
  pending: "warning",
  verified: "success",
  rejected: "danger",
  suspended: "danger",
};

const MODEL_LABEL_KEYS: Record<CompanyModel, MessageKey> = {
  product: "companies.models.product",
  outsourcing: "companies.models.outsourcing",
  startup: "companies.models.startup",
  enterprise: "companies.models.enterprise",
};

const SIZE_LABEL_KEYS: Record<CompanySize, MessageKey> = {
  "1_49": "companies.sizes.1_49",
  "50_149": "companies.sizes.50_149",
  "150_499": "companies.sizes.150_499",
  "500_999": "companies.sizes.500_999",
  "1000_plus": "companies.sizes.1000_plus",
};

const SELECT_CLASS =
  "flex h-10 w-full items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-0 text-sm leading-normal text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60";

function renderStatusIcon(status: OrgVerificationStatus) {
  if (status === "verified") {
    return <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />;
  }
  if (status === "pending") {
    return <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />;
  }
  if (status === "rejected" || status === "suspended") {
    return <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />;
}

const VN_TAX_CODE_RE = /^\d{10}(?:-\d{3})?$/;

export function CompanySettingsForm({ orgSlug, organization }: CompanySettingsFormProps) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();

  const [verificationStatus, setVerificationStatus] = React.useState<OrgVerificationStatus>(
    organization.verificationStatus
  );
  const [name, setName] = React.useState(organization.name);
  const [logoUrl, setLogoUrl] = React.useState(organization.logoUrl ?? "");
  const [websiteUrl, setWebsiteUrl] = React.useState(organization.websiteUrl ?? "");
  const [citySlug, setCitySlug] = React.useState(organization.citySlug ?? "");
  const [address, setAddress] = React.useState(organization.address ?? "");
  const [googleMapsUrl, setGoogleMapsUrl] = React.useState(organization.googleMapsUrl ?? "");
  const [companyModel, setCompanyModel] = React.useState<string>(organization.companyModel ?? "");
  const [companySize, setCompanySize] = React.useState<string>(organization.companySize ?? "");
  const [workingTime, setWorkingTime] = React.useState(organization.workingTime ?? "");
  const [overtimePolicy, setOvertimePolicy] = React.useState(organization.overtimePolicy ?? "");
  const [taxCode, setTaxCode] = React.useState(organization.taxCode ?? "");
  const [descriptionHtml, setDescriptionHtml] = React.useState(() =>
    htmlToEditableMarkdown(organization.descriptionHtml ?? ""),
  );

  const [isSaving, setIsSaving] = React.useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = React.useState(false);
  const [isRemovingLogo, setIsRemovingLogo] = React.useState(false);
  const [removeLogoDialogOpen, setRemoveLogoDialogOpen] = React.useState(false);
  const [isSubmittingVerification, setIsSubmittingVerification] = React.useState(false);
  const [isLookingUpMst, setIsLookingUpMst] = React.useState(false);
  const [vietQrPreview, setVietQrPreview] = React.useState<VietQrBusinessInfo | null>(null);
  const [vietQrNotice, setVietQrNotice] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const logoFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const canSubmitForVerification =
    verificationStatus === "unverified" || verificationStatus === "rejected";

  const mapsValidation = React.useMemo(() => {
    const trimmed = googleMapsUrl.trim();
    if (trimmed.length === 0) {
      return null;
    }
    return validateGoogleMapsInput(trimmed);
  }, [googleMapsUrl]);

  const previewMapLocation = React.useMemo(
    () =>
      resolveCompanyMapLocation({
        name: name.trim() || organization.name,
        address: address.trim() || null,
        citySlug: citySlug || null,
        googleMapsUrl: googleMapsUrl.trim() || null,
      }),
    [name, organization.name, address, citySlug, googleMapsUrl]
  );

  const handleLogoFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    if (file.size > MAX_COMPANY_LOGO_SIZE_BYTES) {
      setErrorMessage(t("wsFull.companySettings.logoTooLargeError"));
      return;
    }

    setIsUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(`/api/workspace/${encodeURIComponent(orgSlug)}/logo`, {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        logoUrl?: string;
        error?: string;
      };

      if (!response.ok || !payload.logoUrl) {
        setErrorMessage(payload.error ?? t("wsFull.companySettings.logoUploadError"));
        return;
      }

      setLogoUrl(payload.logoUrl);
      setSuccessMessage(t("wsFull.companySettings.logoUpdatedSuccess"));
      router.refresh();
    } catch {
      setErrorMessage(t("wsFull.companySettings.logoUploadNetworkError"));
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsRemovingLogo(true);

    try {
      const response = await fetch(`/api/workspace/${encodeURIComponent(orgSlug)}/logo`, {
        method: "DELETE",
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        setErrorMessage(payload.error ?? t("wsFull.companySettings.logoRemoveError"));
        return;
      }

      setLogoUrl("");
      setRemoveLogoDialogOpen(false);
      setSuccessMessage(t("wsFull.companySettings.logoRemovedSuccess"));
      router.refresh();
    } catch {
      setErrorMessage(t("wsFull.companySettings.logoRemoveNetworkError"));
    } finally {
      setIsRemovingLogo(false);
    }
  };

  const handleProfileSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSaving(true);

    try {
      const result = await updateCompanyProfileAction(orgSlug, {
        name: name.trim(),
        logoUrl: logoUrl.trim() || null,
        websiteUrl: websiteUrl.trim() || null,
        citySlug: citySlug || null,
        address: address.trim() || null,
        googleMapsUrl: googleMapsUrl.trim() || null,
        companyModel: (companyModel || null) as CompanyModel | null,
        companySize: (companySize || null) as CompanySize | null,
        workingTime: workingTime.trim() || null,
        overtimePolicy: overtimePolicy.trim() || null,
        taxCode: taxCode.trim() || null,
        descriptionHtml: plainTextToSafeHtml(descriptionHtml) || null,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setSuccessMessage(t("wsFull.companySettings.profileSavedSuccess"));
      router.refresh();
    } finally {
      setIsSaving(false);
    }
  };

  const handleLookupTaxCode = async () => {
    setVietQrNotice(null);
    setVietQrPreview(null);
    const normalized = taxCode.replace(/\s+/g, "").trim();
    if (!VN_TAX_CODE_RE.test(normalized)) {
      setVietQrNotice(t("vietqr.taxCodeInvalidError"));
      return;
    }

    setIsLookingUpMst(true);
    try {
      const response = await lookupBusinessTaxCodeAction({ taxCode: normalized });
      if (!response.ok) {
        if (response.code === "RATE_LIMITED") {
          setVietQrNotice(t("vietqr.rateLimitedMessage"));
        } else if (response.code === "INVALID_TAX_CODE") {
          setVietQrNotice(t("vietqr.taxCodeInvalidError"));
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
  };

  const handleApplyVietQr = () => {
    if (!vietQrPreview) {
      return;
    }
    setName(vietQrPreview.legalName.slice(0, 120));
    if (vietQrPreview.address) {
      setAddress(vietQrPreview.address.slice(0, 240));
    }
    if (vietQrPreview.inferredCitySlug) {
      setCitySlug(vietQrPreview.inferredCitySlug);
    }
    setTaxCode(vietQrPreview.taxCode);
    setVietQrPreview(null);
    setSuccessMessage(t("vietqr.appliedToast"));
  };

  const handleSubmitVerification = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmittingVerification(true);

    try {
      const result = await submitOrgForVerificationAction(orgSlug);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      setVerificationStatus(result.verificationStatus);
      setSuccessMessage(t("verification.submittedSuccess"));
      router.refresh();
    } finally {
      setIsSubmittingVerification(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("verification.companyProfileSection")}</CardTitle>
            <Badge variant={VERIFICATION_BADGE_VARIANT[verificationStatus]} className="gap-1">
              {renderStatusIcon(verificationStatus)}
              <span>{t(VERIFICATION_LABEL_KEYS[verificationStatus])}</span>
            </Badge>
          </div>
          <CardDescription className="mt-1">
            {t("verification.verifiedTrustNote")}
          </CardDescription>
        </div>

        {canSubmitForVerification ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmittingVerification}
            onClick={() => void handleSubmitVerification()}
          >
            <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>
              {isSubmittingVerification
                ? t("wsFull.companySettings.submittingVerification")
                : t("wsFull.companySettings.submitVerificationButton")}
            </span>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent>
        <form onSubmit={handleProfileSubmit} className="flex flex-col gap-4" noValidate>
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {successMessage ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3.5 text-sm text-[var(--status-success-text)]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <CompanyLogo
                  name={name || organization.name}
                  slug={organization.slug}
                  logoUrl={logoUrl || null}
                  size="xl"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {t("wsFull.companySettings.logoTitle")}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                    {t("wsFull.companySettings.logoHint")}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleLogoFileChange(e)}
                  className="sr-only"
                  aria-label={t("wsFull.companySettings.logoFileInputAria")}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUploadingLogo || isRemovingLogo}
                  onClick={() => logoFileInputRef.current?.click()}
                >
                  <ImageUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {isUploadingLogo
                      ? t("wsFull.companySettings.uploadingLogo")
                      : t("wsFull.companySettings.uploadLogoButton")}
                  </span>
                </Button>
                {logoUrl.trim().length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isUploadingLogo || isRemovingLogo}
                    onClick={() => setRemoveLogoDialogOpen(true)}
                    className="text-[var(--status-danger-text)] hover:bg-[var(--status-danger-soft)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {isRemovingLogo
                        ? t("wsFull.common.deleting")
                        : t("wsFull.companySettings.removeLogoButton")}
                    </span>
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="mt-3.5 flex flex-col gap-1.5">
              <Label htmlFor="company-logo-url" className="text-xs text-[var(--text-secondary)]">
                {t("wsFull.companySettings.logoUrlLabel")}
              </Label>
              <Input
                id="company-logo-url"
                name="logoUrl"
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder={t("wsFull.companySettings.logoUrlPlaceholder")}
                spellCheck={false}
                className="bg-[var(--bg-surface)]"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="company-name">{t("wsFull.companySettings.companyNameLabel")}</Label>
              <Input
                id="company-name"
                name="name"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="user-invalid:border-[var(--status-danger)]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-website">{t("companies.websiteLabel")}</Label>
              <Input
                id="company-website"
                name="websiteUrl"
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder={t("wsFull.companySettings.websitePlaceholder")}
                spellCheck={false}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-tax-code">{t("verification.taxCodeOptionalLabel")}</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="company-tax-code"
                  name="taxCode"
                  value={taxCode}
                  onChange={(e) => {
                    setTaxCode(e.target.value);
                    setVietQrNotice(null);
                  }}
                  placeholder={t("vietqr.taxCodePlaceholder")}
                  className="font-mono tabular-nums"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isLookingUpMst || taxCode.trim().length === 0}
                  onClick={() => void handleLookupTaxCode()}
                  className="h-10 shrink-0"
                >
                  {isLookingUpMst ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{isLookingUpMst ? t("vietqr.lookingUp") : t("vietqr.lookupButton")}</span>
                </Button>
              </div>
              {vietQrNotice ? (
                <p role="status" className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{vietQrNotice}</span>
                </p>
              ) : null}
            </div>

            {vietQrPreview ? (
              <div
                role="region"
                aria-label={t("vietqr.foundBannerTitle")}
                className="rounded-xl border border-[var(--accent-sky)]/30 bg-[var(--accent-sky-soft)]/50 p-3.5 text-xs sm:col-span-2"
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

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-city">{t("jobs.cityLabel")}</Label>
              <select
                id="company-city"
                name="citySlug"
                value={citySlug}
                onChange={(e) => setCitySlug(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("wsFull.companySettings.selectCityPlaceholder")}</option>
                {VN_LOCATIONS.map((loc) => (
                  <option key={loc.slug} value={loc.slug}>
                    {formatCityLabel(loc.slug, locale)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-address">{t("companies.addressLabel")}</Label>
              <Input
                id="company-address"
                name="address"
                maxLength={240}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t("wsFull.companySettings.addressPlaceholder")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-model">{t("companies.modelLabel")}</Label>
              <select
                id="company-model"
                name="companyModel"
                value={companyModel}
                onChange={(e) => setCompanyModel(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("wsFull.companySettings.selectModelPlaceholder")}</option>
                {COMPANY_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {t(MODEL_LABEL_KEYS[m])}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-size">{t("companies.sizeLabel")}</Label>
              <select
                id="company-size"
                name="companySize"
                value={companySize}
                onChange={(e) => setCompanySize(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("wsFull.companySettings.selectSizePlaceholder")}</option>
                {COMPANY_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {t(SIZE_LABEL_KEYS[s])}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-working-time">{t("companies.workingTimeLabel")}</Label>
              <Input
                id="company-working-time"
                name="workingTime"
                maxLength={160}
                value={workingTime}
                onChange={(e) => setWorkingTime(e.target.value)}
                placeholder={t("wsFull.companySettings.workingTimePlaceholder")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="company-overtime">{t("companies.overtimePolicyLabel")}</Label>
              <Input
                id="company-overtime"
                name="overtimePolicy"
                maxLength={300}
                value={overtimePolicy}
                onChange={(e) => setOvertimePolicy(e.target.value)}
                placeholder={t("wsFull.companySettings.overtimePlaceholder")}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="company-maps">
                {t("wsFull.companySettings.mapsLabel")}
              </Label>
              <p id="company-maps-hint" className="text-xs text-[var(--text-muted)]">
                {t("wsFull.companySettings.mapsHint")}
              </p>
              <Input
                id="company-maps"
                name="googleMapsUrl"
                type="text"
                value={googleMapsUrl}
                onChange={(e) => setGoogleMapsUrl(e.target.value)}
                placeholder={t("wsFull.companySettings.mapsPlaceholder")}
                spellCheck={false}
                aria-invalid={mapsValidation && !mapsValidation.ok ? true : undefined}
                aria-describedby={
                  mapsValidation && !mapsValidation.ok
                    ? "company-maps-hint company-maps-error"
                    : "company-maps-hint"
                }
              />
              {mapsValidation && !mapsValidation.ok ? (
                <p
                  id="company-maps-error"
                  role="alert"
                  className="text-xs text-[var(--status-danger-text)]"
                >
                  {mapsValidation.error}
                </p>
              ) : null}

              {previewMapLocation.mode === "map" ? (
                <div className="mt-2">
                  <CompanyMapCard
                    organizationName={name.trim() || organization.name}
                    location={previewMapLocation}
                    title={t("wsFull.companySettings.mapsPreviewTitle")}
                    allowReport={false}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="company-description">
                {t("wsFull.companySettings.descriptionLabel")}
              </Label>
              <RichTextToolbarTextarea
                id="company-description"
                name="descriptionHtml"
                rows={6}
                value={descriptionHtml}
                onChange={setDescriptionHtml}
                placeholder={t("wsFull.companySettings.descriptionPlaceholder")}
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={isSaving}>
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{isSaving ? t("wsFull.common.saving") : t("common.save")}</span>
            </Button>
          </div>
        </form>

        <Dialog
          open={removeLogoDialogOpen}
          onOpenChange={(open) => {
            if (!isRemovingLogo) {
              setRemoveLogoDialogOpen(open);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("wsFull.companySettings.removeLogoDialogTitle")}</DialogTitle>
              <DialogDescription>
                {t("wsFull.companySettings.removeLogoDialogDescPrefix")}{" "}
                <span className="font-semibold text-[var(--text-primary)]">
                  {name || organization.name}
                </span>{" "}
                {t("wsFull.companySettings.removeLogoDialogDescSuffix")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={isRemovingLogo}
                onClick={() => setRemoveLogoDialogOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isRemovingLogo}
                onClick={() => void handleRemoveLogo()}
              >
                {isRemovingLogo
                  ? t("wsFull.common.removing")
                  : t("wsFull.companySettings.confirmRemoveLogoButton")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
