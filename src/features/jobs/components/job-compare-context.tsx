"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useT } from "@/components/i18n/locale-provider";
import { MAX_COMPARE_JOBS } from "@/lib/constants";

const DynamicJobCompareDrawer = dynamic(
  () => import("@/features/jobs/components/job-compare-drawer").then((mod) => mod.JobCompareDrawer),
  { ssr: false }
);

const DynamicJobCompareTray = dynamic(
  () => import("@/features/jobs/components/job-compare-tray").then((mod) => mod.JobCompareTray),
  { ssr: false }
);

export interface CompareJobPreview {
  id: string;
  slug: string;
  title: string;
  companyName: string;
}

export interface JobCompareContextValue {
  items: readonly CompareJobPreview[];
  isDrawerOpen: boolean;
  isFull: boolean;
  isSelected: (jobId: string) => boolean;
  toggleJob: (job: CompareJobPreview) => void;
  removeJob: (jobId: string) => void;
  clearAll: () => void;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const STORAGE_KEY = "vnitjobs_compare_jobs_v1";

const NOOP_COMPARE_CONTEXT: JobCompareContextValue = {
  items: [],
  isDrawerOpen: false,
  isFull: false,
  isSelected: () => false,
  toggleJob: () => {},
  removeJob: () => {},
  clearAll: () => {},
  openDrawer: () => {},
  closeDrawer: () => {},
};

const JobCompareContext = React.createContext<JobCompareContextValue>(NOOP_COMPARE_CONTEXT);

const EMPTY_ITEMS: readonly CompareJobPreview[] = [];

const storeListeners = new Set<() => void>();
let cachedRawStorage: string | null | undefined;
let cachedParsedItems: readonly CompareJobPreview[] = EMPTY_ITEMS;

function notifyStoreListeners(): void {
  for (const listener of storeListeners) {
    listener();
  }
}

function subscribeCompareStore(listener: () => void): () => void {
  storeListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      storeListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      cachedRawStorage = undefined;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    storeListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function parseRawStoredItems(raw: string | null): readonly CompareJobPreview[] {
  if (!raw) return EMPTY_ITEMS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_ITEMS;
    const valid: CompareJobPreview[] = [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      if (
        typeof obj.id === "string" &&
        typeof obj.slug === "string" &&
        typeof obj.title === "string" &&
        typeof obj.companyName === "string" &&
        !seen.has(obj.id)
      ) {
        seen.add(obj.id);
        valid.push({
          id: obj.id,
          slug: obj.slug,
          title: obj.title,
          companyName: obj.companyName,
        });
      }
      if (valid.length >= MAX_COMPARE_JOBS) break;
    }
    return valid.length > 0 ? valid : EMPTY_ITEMS;
  } catch {
    return EMPTY_ITEMS;
  }
}

function getClientCompareSnapshot(): readonly CompareJobPreview[] {
  if (typeof window === "undefined") {
    return EMPTY_ITEMS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRawStorage) {
      return cachedParsedItems;
    }
    cachedRawStorage = raw;
    cachedParsedItems = parseRawStoredItems(raw);
    return cachedParsedItems;
  } catch {
    return cachedParsedItems;
  }
}

function getServerCompareSnapshot(): readonly CompareJobPreview[] {
  return EMPTY_ITEMS;
}

function writeStoredItems(nextItems: readonly CompareJobPreview[]): void {
  const normalized = nextItems.length > 0 ? nextItems : EMPTY_ITEMS;
  const serialized = normalized.length > 0 ? JSON.stringify(normalized) : null;
  cachedRawStorage = serialized;
  cachedParsedItems = normalized;

  if (typeof window !== "undefined") {
    try {
      if (serialized === null) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  notifyStoreListeners();
}

/**
 * Returns the Job Compare context, or a safe no-op default when rendered
 * outside `<JobCompareProvider>` (e.g. isolated unit tests for `JobCard`).
 */
export function useJobCompare(): JobCompareContextValue {
  return React.useContext(JobCompareContext);
}

export function JobCompareProvider({ children }: { children: React.ReactNode }) {
  const t = useT();
  const items = React.useSyncExternalStore(
    subscribeCompareStore,
    getClientCompareSnapshot,
    getServerCompareSnapshot
  );
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);
  const [hasOpenedDrawer, setHasOpenedDrawer] = React.useState(false);

  const isSelected = React.useCallback(
    (jobId: string) => items.some((item) => item.id === jobId),
    [items]
  );

  const toggleJob = React.useCallback(
    (job: CompareJobPreview) => {
      const prev = getClientCompareSnapshot();
      if (prev.some((item) => item.id === job.id)) {
        writeStoredItems(prev.filter((item) => item.id !== job.id));
        return;
      }
      if (prev.length >= MAX_COMPARE_JOBS) {
        toast.warning(t("compare.fullTitle"), {
          description: t("compare.fullNotice"),
        });
        return;
      }
      writeStoredItems([...prev, job]);
    },
    [t],
  );

  const removeJob = React.useCallback((jobId: string) => {
    const prev = getClientCompareSnapshot();
    writeStoredItems(prev.filter((item) => item.id !== jobId));
  }, []);

  const clearAll = React.useCallback(() => {
    writeStoredItems(EMPTY_ITEMS);
    setIsDrawerOpen(false);
  }, []);

  const openDrawer = React.useCallback(() => {
    setHasOpenedDrawer(true);
    setIsDrawerOpen(true);
  }, []);

  const closeDrawer = React.useCallback(() => {
    setIsDrawerOpen(false);
  }, []);

  const value = React.useMemo<JobCompareContextValue>(
    () => ({
      items,
      isDrawerOpen,
      isFull: items.length >= MAX_COMPARE_JOBS,
      isSelected,
      toggleJob,
      removeJob,
      clearAll,
      openDrawer,
      closeDrawer,
    }),
    [items, isDrawerOpen, isSelected, toggleJob, removeJob, clearAll, openDrawer, closeDrawer]
  );

  return (
    <JobCompareContext.Provider value={value}>
      {children}
      {items.length > 0 ? <DynamicJobCompareTray /> : null}
      {hasOpenedDrawer || isDrawerOpen ? <DynamicJobCompareDrawer /> : null}
    </JobCompareContext.Provider>
  );
}
