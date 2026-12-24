"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const SAFETY_TIMEOUT_MS = 10_000;
const RESET_AFTER_DONE_MS = 480;

function isPlainLeftClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * 2px Signal Emerald progress bar pinned to the top edge.
 *
 * Driven by DOM data-attributes instead of React state: the click listener
 * flips `data-state="loading"`, and a pathname change flips it to `done`.
 * No re-render per navigation, and the animation is pure transform/opacity
 * on the compositor (scaleX), never width.
 */
export function RouteProgressBar() {
  const pathname = usePathname();
  const barRef = React.useRef<HTMLDivElement>(null);
  const timersRef = React.useRef<number[]>([]);
  const rafRef = React.useRef<number | null>(null);

  const clearTimers = React.useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const finish = React.useCallback(() => {
    const bar = barRef.current;
    if (!bar) {
      return;
    }
    if (rafRef.current !== null) {
      clearTimers();
      bar.dataset.state = "idle";
      return;
    }
    if (bar.dataset.state !== "loading") {
      return;
    }
    clearTimers();
    bar.dataset.state = "done";
    timersRef.current.push(
      window.setTimeout(() => {
        if (barRef.current) {
          barRef.current.dataset.state = "idle";
        }
      }, RESET_AFTER_DONE_MS)
    );
  }, [clearTimers]);

  React.useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!isPlainLeftClick(event)) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }
      if (anchor.target && anchor.target !== "_self") {
        return;
      }
      if (anchor.hasAttribute("download")) {
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      // Only same-origin route changes; query-only / hash-only jumps are instant.
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) {
        return;
      }

      const bar = barRef.current;
      if (!bar) {
        return;
      }
      clearTimers();
      bar.dataset.state = "idle";
      // Defer to the next animation frame instead of forcing a synchronous layout flush on click.
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (barRef.current) {
          barRef.current.dataset.state = "loading";
        }
      });
      timersRef.current.push(window.setTimeout(finish, SAFETY_TIMEOUT_MS));
    };

    document.addEventListener("click", handleClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      clearTimers();
    };
  }, [clearTimers, finish]);

  React.useEffect(() => {
    finish();
  }, [pathname, finish]);

  return <div ref={barRef} aria-hidden="true" data-state="idle" className="vn-route-progress" />;
}
