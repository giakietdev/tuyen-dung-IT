"use client";

import * as React from "react";
import { Pause, Play } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface MarqueePauseButtonProps {
  paused: boolean;
  onToggle: () => void;
  tone?: "light" | "dark";
  className?: string;
}

/**
 * WCAG 2.2.2 (Pause, Stop, Hide) control. The visible label itself flips
 * between "Tạm dừng" / "Chạy tiếp"; we deliberately do NOT add aria-pressed,
 * otherwise screen readers announce a contradictory "Tạm dừng, pressed".
 */
export function MarqueePauseButton({
  paused,
  onToggle,
  tone = "light",
  className,
}: MarqueePauseButtonProps) {
  const t = useT();
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors duration-150 motion-reduce:hidden",
        tone === "dark"
          ? "border-[var(--stage-border)] bg-[var(--stage-surface)] text-[var(--stage-text-muted)] hover:border-[var(--stage-border-strong)] hover:text-[var(--stage-text)]"
          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
        className
      )}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      <span>{paused ? t("motion.resume") : t("motion.pause")}</span>
    </button>
  );
}

export interface KineticMarqueeProps {
  /** Accessible name of the scrolling region. */
  label: string;
  items: React.ReactNode[];
  axis?: "x" | "y";
  /** x: false = right-to-left, true = left-to-right. y: false = upward, true = downward. */
  reverse?: boolean;
  durationSeconds?: number;
  /** Controlled pause state (lets several rows share one button). */
  paused?: boolean;
  onPausedChange?: (paused: boolean) => void;
  /** Render the built-in pause button. Disable only when a shared button controls this row. */
  showControl?: boolean;
  tone?: "light" | "dark";
  className?: string;
  listClassName?: string;
}

/**
 * Recursively marks interactive descendants inside the visual marquee clone
 * with tabIndex={-1} so keyboard Tab never enters the aria-hidden duplicate
 * while pointer hover & clicks continue working 100% of the time (unlike
 * HTML `inert`, which blocks pointer events on 50% of the scrolling loop).
 */
function stripCloneTabFocus(node: React.ReactNode): React.ReactNode {
  if (!React.isValidElement<Record<string, unknown>>(node)) {
    return node;
  }

  const props = node.props;
  const isInteractive =
    node.type === "a" ||
    node.type === "button" ||
    node.type === "input" ||
    node.type === "select" ||
    node.type === "textarea" ||
    "href" in props ||
    "onClick" in props ||
    typeof props.tabIndex === "number";

  const nextChildren =
    props.children !== undefined
      ? React.Children.map(props.children as React.ReactNode, stripCloneTabFocus)
      : undefined;

  if (!isInteractive && nextChildren === undefined) {
    return node;
  }

  const patch: Record<string, unknown> = {};
  if (isInteractive) {
    patch.tabIndex = -1;
  }
  if (nextChildren !== undefined) {
    patch.children = nextChildren;
  }

  return React.cloneElement(node, patch);
}

/**
 * Seamless CSS marquee: the item list is rendered twice inside one track that
 * translates by -50% (translate3d → compositor layer, zero layout per frame).
 * The clone uses aria-hidden="true" + tabIndex={-1} (not `inert`) so keyboard
 * Tab and screen readers visit items once while hover & click work on 100% of
 * the scrolling track. Pauses on :hover / :focus-within / button, and becomes
 * a static wrapped list under prefers-reduced-motion: reduce (see globals.css).
 */
export function KineticMarquee({
  label,
  items,
  axis = "x",
  reverse = false,
  durationSeconds = 40,
  paused: controlledPaused,
  onPausedChange,
  showControl = true,
  tone = "light",
  className,
  listClassName,
}: KineticMarqueeProps) {
  const [uncontrolledPaused, setUncontrolledPaused] = React.useState(false);
  const isControlled = controlledPaused !== undefined;
  const paused = isControlled ? controlledPaused : uncontrolledPaused;

  const togglePaused = () => {
    const next = !paused;
    if (!isControlled) {
      setUncontrolledPaused(next);
    }
    onPausedChange?.(next);
  };

  const listClasses = cn(
    "m-0 flex shrink-0 list-none",
    axis === "x" ? "items-center gap-3 px-0 py-1.5 pr-3" : "flex-col gap-3 p-0 pb-3",
    listClassName
  );

  const marqueeStyle = {
    "--vn-marquee-duration": `${durationSeconds}s`,
  } as React.CSSProperties;

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-col gap-3",
        axis === "y" && "overflow-hidden",
        className
      )}
    >
      <div
        role="region"
        aria-label={label}
        className={cn("vn-marquee", axis === "y" && "min-h-0 flex-1")}
        data-axis={axis}
        data-reverse={reverse ? "true" : "false"}
        data-paused={paused ? "true" : "false"}
        style={marqueeStyle}
      >
        <div className="vn-marquee-track">
          <ul className={listClasses}>
            {items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
          <ul className={cn(listClasses, "vn-marquee-clone")} aria-hidden="true">
            {items.map((item, index) => (
              <li key={index}>{stripCloneTabFocus(item)}</li>
            ))}
          </ul>
        </div>
      </div>
      {showControl ? (
        <div className="flex shrink-0 justify-end">
          <MarqueePauseButton paused={paused} onToggle={togglePaused} tone={tone} />
        </div>
      ) : null}
    </div>
  );
}
