"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flag,
  Laptop,
  Map,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { reportWrongCompanyLocationAction } from "@/features/companies/actions";
import type { ResolvedMapLocation } from "@/lib/google-maps";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface CompanyMapCardProps {
  organizationId?: string;
  organizationName: string;
  location: ResolvedMapLocation;
  title?: string;
  defaultEmail?: string | null;
  allowReport?: boolean;
  className?: string;
}

export function CompanyMapCard({
  organizationId,
  organizationName,
  location,
  title,
  defaultEmail,
  allowReport = true,
  className,
}: CompanyMapCardProps) {
  // Render iframe immediately on initial SSR/mount (with native loading="lazy"),
  // and debounce subsequent URL updates (e.g. live typing in Workspace Settings).
  const [activeEmbedUrl, setActiveEmbedUrl] = React.useState<string | null>(location.embedUrl);
  const [loadedEmbedUrl, setLoadedEmbedUrl] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  const [description, setDescription] = React.useState("");
  const [reporterEmail, setReporterEmail] = React.useState(defaultEmail ?? "");
  const [reportError, setReportError] = React.useState<string | null>(null);
  const [reportSubmitted, setReportSubmitted] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (location.embedUrl === activeEmbedUrl) {
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveEmbedUrl(location.embedUrl);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [location.embedUrl, activeEmbedUrl]);

  const iframeLoaded = Boolean(activeEmbedUrl && loadedEmbedUrl === activeEmbedUrl);

  if (location.mode === "empty") {
    return null;
  }

  if (location.mode === "remote") {
    return (
      <Card className={cn("shadow-[var(--shadow-crisp)]", className)}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Laptop
                className="h-4 w-4 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{title ?? t("map.remoteTitle")}</span>
            </CardTitle>
            <Badge variant="success">{t("map.remoteBadge")}</Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <p className="font-medium text-[var(--text-primary)]">
              {location.displayAddress ?? "Làm việc từ xa (Remote)"}
            </p>
            <p className="mt-1 text-[var(--text-muted)]">
              Vị trí này hỗ trợ làm việc từ xa và không yêu cầu di chuyển tới văn phòng trụ sở của{" "}
              {organizationName}.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const cardTitle =
    title ??
    (location.isBranchOverride ? t("map.branchLocationTitle") : t("map.officeLocationTitle"));

  const handleCopyAddress = async () => {
    if (!location.displayAddress) {
      return;
    }
    try {
      await navigator.clipboard.writeText(location.displayAddress);
      setCopied(true);
      toast.success("Đã sao chép địa chỉ văn phòng.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Trình duyệt không cho phép sao chép tự động.");
    }
  };

  const handleReportOpenChange = (nextOpen: boolean) => {
    setReportOpen(nextOpen);
    if (!nextOpen) {
      setReportError(null);
      if (reportSubmitted) {
        setDescription("");
        setReportSubmitted(false);
      }
    }
  };

  const handleReportSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReportError(null);

    if (!organizationId) {
      return;
    }

    if (description.trim().length < 10) {
      setReportError("Vui lòng mô tả chi tiết vị trí sai (tối thiểu 10 ký tự).");
      return;
    }

    startTransition(async () => {
      const result = await reportWrongCompanyLocationAction({
        organizationId,
        description: description.trim(),
        reporterEmail: reporterEmail.trim() || undefined,
      });

      if (!result.ok) {
        setReportError(result.error);
        return;
      }

      setReportSubmitted(true);
      toast.success("Đã ghi nhận báo cáo vị trí sai. Cảm ơn bạn đã góp ý.");
    });
  };

  return (
    <Card className={cn("shadow-[var(--shadow-crisp)]", className)}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <MapPin
              className="h-4 w-4 text-[var(--accent-primary)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{cardTitle}</span>
          </CardTitle>
          {location.cityLabel ? <Badge variant="outline">{location.cityLabel}</Badge> : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3 pt-0">
        {location.displayAddress ? (
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {location.displayAddress}
          </p>
        ) : null}

        {/* Direct Google Maps embed with native loading="lazy" + fixed height (0 CLS) */}
        {activeEmbedUrl ? (
          <div className="relative h-56 w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] [contain:layout_style_paint]">
            {!iframeLoaded ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--accent-primary)]">
                  <Map className="h-4 w-4" strokeWidth={1.75} />
                </div>
                <span>Đang tải bản đồ...</span>
              </div>
            ) : null}
            <iframe
              key={activeEmbedUrl}
              src={activeEmbedUrl}
              title={`Bản đồ vị trí ${organizationName}`}
              width={600}
              height={224}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              onLoad={() => setLoadedEmbedUrl(activeEmbedUrl)}
              className="relative z-[1] h-full w-full border-0"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {location.displayAddress ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleCopyAddress()}
              className="flex-1"
            >
              {copied ? (
                <Check
                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{copied ? t("map.copiedAddress") : t("map.copyAddress")}</span>
            </Button>
          ) : null}

          {location.directionsUrl ? (
            <a
              href={location.directionsUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "flex-1 whitespace-nowrap"
              )}
            >
              <span>{t("map.directions")}</span>
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </a>
          ) : null}
        </div>

        {allowReport && organizationId ? (
          <div className="border-t border-[var(--border-default)] pt-2.5">
            <Dialog open={reportOpen} onOpenChange={handleReportOpenChange}>
              <DialogTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--accent-coral-text)]">
                <Flag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("map.reportWrongLocation")}</span>
              </DialogTrigger>

              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Báo vị trí bản đồ không chính xác</DialogTitle>
                  <DialogDescription>
                    Giúp VN.ITJobs cập nhật đúng địa chỉ văn phòng của{" "}
                    <span className="font-medium text-[var(--text-primary)]">
                      {organizationName}
                    </span>
                    .
                  </DialogDescription>
                </DialogHeader>

                {reportSubmitted ? (
                  <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]">
                    <div className="flex items-center gap-2 font-semibold">
                      <CheckCircle2
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Đã gửi báo cáo thành công</span>
                    </div>
                    <p>
                      Quản trị viên sẽ kiểm tra và điều chỉnh lại thông tin địa chỉ của doanh nghiệp
                      này.
                    </p>
                    <DialogFooter className="mt-2">
                      <Button type="button" onClick={() => handleReportOpenChange(false)}>
                        {t("common.close")}
                      </Button>
                    </DialogFooter>
                  </div>
                ) : (
                  <form onSubmit={handleReportSubmit} className="mt-4 flex flex-col gap-4" noValidate>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="wrong-location-description">Mô tả vị trí đúng</Label>
                      <p
                        id="wrong-location-hint"
                        className="text-xs text-[var(--text-muted)]"
                      >
                        Ghi rõ địa chỉ thực tế hoặc chi nhánh đúng (tối thiểu 10 ký tự).
                      </p>
                      <textarea
                        id="wrong-location-description"
                        rows={3}
                        required
                        minLength={10}
                        maxLength={2000}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        aria-invalid={reportError ? true : undefined}
                        aria-describedby={
                          reportError
                            ? "wrong-location-hint wrong-location-error"
                            : "wrong-location-hint"
                        }
                        placeholder="Ví dụ: Văn phòng đã chuyển sang tòa nhà mới tại Quận 1, TP.HCM..."
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="wrong-location-email">
                        Email liên hệ (bắt buộc nếu chưa đăng nhập)
                      </Label>
                      <Input
                        id="wrong-location-email"
                        type="email"
                        value={reporterEmail}
                        onChange={(event) => setReporterEmail(event.target.value)}
                        placeholder="ban@example.com"
                      />
                    </div>

                    {reportError ? (
                      <p
                        id="wrong-location-error"
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
                      >
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{reportError}</span>
                      </p>
                    ) : null}

                    <DialogFooter>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleReportOpenChange(false)}
                        disabled={isPending}
                      >
                        {t("common.cancel")}
                      </Button>
                      <Button type="submit" disabled={isPending}>
                        {isPending ? t("common.loading") : "Gửi báo cáo"}
                      </Button>
                    </DialogFooter>
                  </form>
                )}
              </DialogContent>
            </Dialog>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
