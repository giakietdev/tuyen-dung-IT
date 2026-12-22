"use client";

import * as React from "react";
import { X } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("hidden") && el.getAttribute("aria-hidden") !== "true",
  );
}

// Reference-counted body scroll lock shared across Sheet and Dialog via dataset
// so nested overlays never prematurely unlock scrolling.
function acquireBodyScrollLock(): void {
  const body = document.body;
  const count = Number(body.dataset.vnScrollLockCount ?? "0");
  if (count === 0) {
    body.dataset.vnScrollLockPrevOverflow = body.style.overflow;
    body.style.overflow = "hidden";
  }
  body.dataset.vnScrollLockCount = String(count + 1);
}

function releaseBodyScrollLock(): void {
  const body = document.body;
  const count = Number(body.dataset.vnScrollLockCount ?? "0");
  if (count <= 1) {
    body.style.overflow = body.dataset.vnScrollLockPrevOverflow ?? "";
    delete body.dataset.vnScrollLockCount;
    delete body.dataset.vnScrollLockPrevOverflow;
    return;
  }
  body.dataset.vnScrollLockCount = String(count - 1);
}

interface SheetContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  titleId: string;
}

const SheetContext = React.createContext<SheetContextValue | null>(null);

function useSheetContext(): SheetContextValue {
  const ctx = React.useContext(SheetContext);
  if (!ctx) {
    throw new Error("Sheet components must be used within <Sheet>");
  }
  return ctx;
}

export interface SheetProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}

export function Sheet({ open, defaultOpen = false, onOpenChange, children }: SheetProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const titleId = React.useId();
  const isControlled = open !== undefined;
  const currentOpen = isControlled ? open : uncontrolledOpen;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  React.useEffect(() => {
    if (!currentOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentOpen, setOpen]);

  return (
    <SheetContext.Provider value={{ open: currentOpen, setOpen, titleId }}>
      {children}
    </SheetContext.Provider>
  );
}

export function SheetTrigger({
  children,
  className,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { setOpen } = useSheetContext();
  return (
    <button
      type="button"
      className={className}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          setOpen(true);
        }
      }}
      {...props}
    >
      {children}
    </button>
  );
}

export function SheetClose({
  children,
  className,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { setOpen } = useSheetContext();
  return (
    <button
      type="button"
      className={className}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          setOpen(false);
        }
      }}
      {...props}
    >
      {children}
    </button>
  );
}

const SIDE_CLASSES = {
  right: "inset-y-0 right-0 h-full w-full max-w-[420px] border-l",
  left: "inset-y-0 left-0 h-full w-full max-w-[360px] border-r",
  top: "inset-x-0 top-0 w-full border-b",
  bottom: "inset-x-0 bottom-0 w-full border-t",
} as const;

export interface SheetContentProps extends React.HTMLAttributes<HTMLDivElement> {
  side?: keyof typeof SIDE_CLASSES;
  showCloseButton?: boolean;
  layout?: "scroll" | "fixed-chrome";
}

export function SheetContent({
  side = "right",
  showCloseButton = true,
  layout = "scroll",
  className,
  children,
  ...props
}: SheetContentProps) {
  const { open, setOpen, titleId } = useSheetContext();
  const t = useT();
  const contentRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    acquireBodyScrollLock();

    const container = contentRef.current;
    if (container && !container.contains(document.activeElement)) {
      const focusables = getFocusableElements(container);
      (focusables[0] ?? container).focus();
    }

    const handleTrapKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !contentRef.current) {
        return;
      }
      const focusables = getFocusableElements(contentRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        contentRef.current.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !contentRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (active === last || !contentRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleTrapKeyDown);
    return () => {
      window.removeEventListener("keydown", handleTrapKeyDown);
      releaseBodyScrollLock();
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden="true"
        data-testid="sheet-backdrop"
        className="fixed inset-0 overflow-hidden overscroll-contain bg-[var(--stage-bg)]/40 backdrop-blur-[2px] transition-opacity duration-200"
        onClick={() => setOpen(false)}
      />
      <div
        ref={contentRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "fixed z-10 flex max-h-dvh flex-col overscroll-contain border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[0_0_0_1px_rgba(9,9,11,0.03),0_16px_40px_-12px_rgba(9,9,11,0.22)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none",
          layout === "fixed-chrome" ? "overflow-hidden" : "overflow-y-auto",
          SIDE_CLASSES[side],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setOpen(false)}
            className="absolute right-4 top-4 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-1 border-b border-[var(--border-default)] px-5 py-4 pr-14",
        className,
      )}
      {...props}
    />
  );
}

export function SheetTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  const { titleId } = useSheetContext();
  return (
    <h2
      id={titleId}
      className={cn(
        "text-base font-semibold leading-snug tracking-[-0.01em] text-[var(--text-primary)]",
        className,
      )}
      {...props}
    />
  );
}

export function SheetDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-xs leading-relaxed text-[var(--text-muted)]", className)} {...props} />;
}

export function SheetFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "mt-auto flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-default)] px-5 py-3",
        className,
      )}
      {...props}
    />
  );
}
