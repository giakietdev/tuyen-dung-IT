"use client";

import * as React from "react";
import { Flag, AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { reportJobAction } from "@/features/jobs/actions";
import type { JobReportType } from "@/features/jobs/schemas";
import { t } from "@/lib/i18n";

export interface ReportJobDialogProps {
  jobId: string;
  jobTitle: string;
  defaultEmail?: string | null;
}

const REPORT_TYPE_OPTIONS: ReadonlyArray<{ value: JobReportType; label: string }> = [
  { value: "scam_job", label: "Tin nghi lừa đảo, thu phí hoặc sai sự thật" },
  { value: "spam_company", label: "Công ty spam hoặc mạo danh doanh nghiệp" },
  { value: "bug_report", label: "Lỗi hiển thị hoặc liên kết hỏng" },
  { value: "feature_feedback", label: "Góp ý cải thiện khác" },
];

export function ReportJobDialog({ jobId, jobTitle, defaultEmail }: ReportJobDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [type, setType] = React.useState<JobReportType>("scam_job");
  const [description, setDescription] = React.useState("");
  const [reporterEmail, setReporterEmail] = React.useState(defaultEmail ?? "");
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setError(null);
      if (submitted) {
        setDescription("");
        setSubmitted(false);
      }
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (description.trim().length < 10) {
      setError("Vui lòng mô tả chi tiết ít nhất 10 ký tự để quản trị viên xử lý.");
      return;
    }

    startTransition(async () => {
      const result = await reportJobAction({
        jobId,
        type,
        description: description.trim(),
        reporterEmail: reporterEmail.trim() || undefined,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setSubmitted(true);
      toast.success("Đã ghi nhận báo cáo của bạn. Cảm ơn bạn đã góp phần giữ môi trường minh bạch.");
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[#fed7aa] hover:bg-[var(--accent-coral-soft)]/70 hover:text-[var(--accent-coral-text)]">
        <Flag className="h-4 w-4 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("jobs.reportJob")}</span>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("jobs.reportJob")}</DialogTitle>
          <DialogDescription>
            Báo cáo tin <span className="font-medium text-[var(--text-primary)]">{jobTitle}</span>{" "}
            nếu phát hiện dấu hiệu thu phí, lừa đảo hoặc thông tin không đúng thực tế.
          </DialogDescription>
        </DialogHeader>

        {submitted ? (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Đã gửi báo cáo thành công</span>
            </div>
            <p>Đội ngũ kiểm duyệt VN.ITJobs sẽ rà soát tin tuyển dụng này trong thời gian sớm nhất.</p>
            <DialogFooter className="mt-2">
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t("common.close")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-type">Loại báo cáo</Label>
              <select
                id="report-type"
                value={type}
                onChange={(event) => setType(event.target.value as JobReportType)}
                className="h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
              >
                {REPORT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-description">Mô tả chi tiết</Label>
              <textarea
                id="report-description"
                rows={4}
                required
                minLength={10}
                maxLength={2000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Nêu rõ dấu hiệu bất thường (ví dụ: yêu cầu đặt cọc, sai lệch mức lương, giả mạo doanh nghiệp)..."
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-email">Email liên hệ (không bắt buộc)</Label>
              <Input
                id="report-email"
                type="email"
                value={reporterEmail}
                onChange={(event) => setReporterEmail(event.target.value)}
                placeholder="ban@example.com"
              />
            </div>

            {error ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{error}</span>
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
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
  );
}
