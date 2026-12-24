"use client";

import * as React from "react";
import dynamic from "next/dynamic";

const DynamicCopilotDrawer = dynamic(
  () => import("./copilot-drawer").then((mod) => mod.CopilotDrawer),
  { ssr: false }
);

export function preloadCopilotDrawer(): void {
  void import("./copilot-drawer");
}

export interface LazyCopilotDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LazyCopilotDrawer({ open, onOpenChange }: LazyCopilotDrawerProps) {
  const [hasMounted, setHasMounted] = React.useState(open);
  const [pendingPrompt, setPendingPrompt] = React.useState<string | null>(null);

  if (open && !hasMounted) {
    setHasMounted(true);
  }

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setHasMounted(true);
        onOpenChange(!open);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  React.useEffect(() => {
    const handleOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && typeof detail.prompt === "string") {
        setPendingPrompt(detail.prompt);
      }
      setHasMounted(true);
      onOpenChange(true);
    };

    window.addEventListener("vnitjobs:open-copilot", handleOpenEvent);
    return () => window.removeEventListener("vnitjobs:open-copilot", handleOpenEvent);
  }, [onOpenChange]);

  if (!hasMounted) {
    return null;
  }

  return (
    <DynamicCopilotDrawer
      open={open}
      onOpenChange={onOpenChange}
      initialPrompt={pendingPrompt}
      disableGlobalHotkeys
    />
  );
}
