"use client";

import * as React from "react";

export interface JobViewTrackerProps {
  slug: string;
}

export function JobViewTracker({ slug }: JobViewTrackerProps) {
  const firedSlugRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!slug || firedSlugRef.current === slug) {
      return;
    }

    const storageKey = `vn_viewed:${slug}`;
    try {
      if (window.sessionStorage.getItem(storageKey) === "1") {
        firedSlugRef.current = slug;
        return;
      }
      window.sessionStorage.setItem(storageKey, "1");
    } catch {
      // Ignore storage access errors in private/restricted browsers
    }

    firedSlugRef.current = slug;

    void fetch(`/api/jobs/${encodeURIComponent(slug)}/view`, {
      method: "POST",
      keepalive: true,
    }).catch(() => undefined);
  }, [slug]);

  return null;
}
