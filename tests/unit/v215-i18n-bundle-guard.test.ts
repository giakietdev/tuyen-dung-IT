import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  LocaleNamespaceProvider,
  LocaleProvider,
  useT,
} from "@/components/i18n/locale-provider";
import {
  pickClientMessages,
  translate,
  type MessageKey,
  type MessageSlice,
} from "@/lib/i18n";
import { createTranslatorFromMap, flattenMessageTree } from "@/lib/i18n-core";
import {
  ADMIN_CLIENT_NAMESPACES,
  AUTH_CLIENT_NAMESPACES,
  CANDIDATE_CLIENT_NAMESPACES,
  EMPLOYERS_CLIENT_NAMESPACES,
  ROOT_CLIENT_NAMESPACES,
  WORKSPACE_CLIENT_NAMESPACES,
} from "@/lib/i18n-namespaces";
import viMessages from "@/messages/vi.json";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/features/i18n/actions", () => ({
  setLocaleAction: vi.fn(async () => ({ ok: true, locale: "vi" })),
}));

afterEach(() => {
  cleanup();
  document.documentElement.lang = "";
});

const REPO_ROOT = process.cwd();
const SRC_ROOT = path.resolve(REPO_ROOT, "src");
const VALID_TOP_NAMESPACES = new Set(Object.keys(viMessages));
const ALL_VI_FLAT_KEYS = new Set(
  Object.keys(flattenMessageTree(viMessages as unknown as Record<string, unknown>))
);

type PortalName = "root" | "auth" | "candidate" | "workspace" | "admin" | "employers";

const PORTAL_SLICES: Record<PortalName, readonly MessageSlice[]> = {
  root: ROOT_CLIENT_NAMESPACES,
  auth: [...ROOT_CLIENT_NAMESPACES, ...AUTH_CLIENT_NAMESPACES],
  candidate: [...ROOT_CLIENT_NAMESPACES, ...CANDIDATE_CLIENT_NAMESPACES],
  workspace: [...ROOT_CLIENT_NAMESPACES, ...WORKSPACE_CLIENT_NAMESPACES],
  admin: [...ROOT_CLIENT_NAMESPACES, ...ADMIN_CLIENT_NAMESPACES],
  employers: [...ROOT_CLIENT_NAMESPACES, ...EMPLOYERS_CLIENT_NAMESPACES],
};

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function parseSourceFile(absPath: string, source: string): ts.SourceFile {
  return ts.createSourceFile(
    absPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}

function hasUseClientDirective(sf: ts.SourceFile): boolean {
  for (const stmt of sf.statements) {
    if (ts.isExpressionStatement(stmt) && ts.isStringLiteral(stmt.expression)) {
      if (stmt.expression.text === "use client") {
        return true;
      }
      continue;
    }
    break;
  }
  return false;
}

function isValueImport(stmt: ts.ImportDeclaration): boolean {
  const clause = stmt.importClause;
  if (!clause) {
    // Side-effect import (e.g. `import "@/lib/i18n"`)
    return true;
  }
  if (clause.isTypeOnly) {
    return false;
  }
  if (clause.name) {
    return true;
  }
  const bindings = clause.namedBindings;
  if (!bindings) {
    return false;
  }
  if (ts.isNamespaceImport(bindings)) {
    return true;
  }
  return bindings.elements.some((el) => !el.isTypeOnly);
}

function resolveImportToRel(
  fromRel: string,
  spec: string,
  knownFiles: ReadonlySet<string>
): string | null {
  let base: string;
  if (spec.startsWith("@/")) {
    base = `src/${spec.slice(2)}`;
  } else if (spec.startsWith(".")) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  } else {
    return null;
  }

  for (const cand of [
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    base,
  ]) {
    if (knownFiles.has(cand)) {
      return cand;
    }
  }
  return null;
}

function portalForAppFile(rel: string): PortalName {
  if (rel.startsWith("src/app/admin/")) return "admin";
  if (rel.startsWith("src/app/workspace/")) return "workspace";
  if (rel.startsWith("src/app/candidate/")) return "candidate";
  if (rel.startsWith("src/app/auth/")) return "auth";
  if (rel.startsWith("src/app/employers/")) return "employers";
  return "root";
}

function fallbackPortalForClientFile(rel: string): PortalName {
  if (rel.startsWith("src/features/admin/") || rel.startsWith("src/app/admin/")) return "admin";
  if (
    rel.startsWith("src/features/workspace/") ||
    rel.startsWith("src/features/ats/") ||
    rel.startsWith("src/features/talent-pool/") ||
    rel.includes("workspace-shell")
  ) {
    return "workspace";
  }
  if (rel.startsWith("src/features/auth/") || rel.startsWith("src/components/auth/")) return "auth";
  if (
    rel.startsWith("src/features/candidate/") ||
    rel.startsWith("src/features/applications/") ||
    rel.includes("candidate-shell")
  ) {
    return "candidate";
  }
  if (rel.startsWith("src/components/employers/") || rel.startsWith("src/app/employers/")) {
    return "employers";
  }
  return "root";
}

interface ExtractedI18nReferences {
  exactKeys: Set<string>;
  templatePrefixes: Set<string>;
}

function extractClientI18nReferences(sf: ts.SourceFile): ExtractedI18nReferences {
  const exactKeys = new Set<string>();
  const templatePrefixes = new Set<string>();

  function visit(node: ts.Node): void {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const text = node.text;
      if (ALL_VI_FLAT_KEYS.has(text)) {
        exactKeys.add(text);
      }
    } else if (ts.isTemplateExpression(node)) {
      const head = node.head.text;
      const dotIdx = head.indexOf(".");
      if (dotIdx > 0) {
        const topNs = head.slice(0, dotIdx);
        if (VALID_TOP_NAMESPACES.has(topNs)) {
          templatePrefixes.add(head);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { exactKeys, templatePrefixes };
}

describe("VN.ITJobs v2.15 — Client i18n Bundle & Route-Slicing Guards", () => {
  const allAbsFiles = walkTsFiles(SRC_ROOT);
  const fileInfo = new Map<
    string,
    {
      rel: string;
      source: string;
      sf: ts.SourceFile;
      isClient: boolean;
      importSpecs: Set<string>;
    }
  >();

  for (const absPath of allAbsFiles) {
    const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
    const source = fs.readFileSync(absPath, "utf8");
    const sf = parseSourceFile(absPath, source);
    const isClient = hasUseClientDirective(sf);
    const importSpecs = new Set<string>();

    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
        importSpecs.add(stmt.moduleSpecifier.text);
      } else if (
        ts.isExportDeclaration(stmt) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        importSpecs.add(stmt.moduleSpecifier.text);
      }
    }

    // Also include dynamic `import("...")` targets so lazy client chunks are traced accurately.
    function collectDynamicImports(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length > 0 &&
        ts.isStringLiteral(node.arguments[0]!)
      ) {
        importSpecs.add(node.arguments[0]!.text);
      }
      ts.forEachChild(node, collectDynamicImports);
    }
    collectDynamicImports(sf);

    fileInfo.set(rel, { rel, source, sf, isClient, importSpecs });
  }

  it("forbids EVERY 'use client' file in src/ from value-importing @/lib/i18n or @/messages/*", () => {
    const clientFiles = [...fileInfo.values()].filter((info) => info.isClient);
    expect(clientFiles.length).toBeGreaterThan(80);

    const violations: Array<{ file: string; specifier: string }> = [];

    for (const info of clientFiles) {
      for (const stmt of info.sf.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) {
          continue;
        }
        const spec = stmt.moduleSpecifier.text;
        const isForbiddenModule =
          spec === "@/lib/i18n" ||
          spec.startsWith("@/messages/") ||
          spec.endsWith("/messages/vi.json") ||
          spec.endsWith("/messages/en.json");
        if (isForbiddenModule && isValueImport(stmt)) {
          violations.push({ file: info.rel, specifier: spec });
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("ensures EVERY 'use client' file's static keys and dynamic template namespaces are 100% covered by ROOT + owning portal layout", () => {
    const knownFiles = new Set(fileInfo.keys());
    const clientPortals = new Map<string, Set<PortalName>>();

    for (const rel of knownFiles) {
      if (!rel.startsWith("src/app/")) {
        continue;
      }
      const portal = portalForAppFile(rel);
      const visited = new Set<string>([rel]);
      const queue = [rel];

      while (queue.length > 0) {
        const current = queue.shift()!;
        const info = fileInfo.get(current);
        if (!info) continue;

        if (info.isClient) {
          let portals = clientPortals.get(current);
          if (!portals) {
            portals = new Set<PortalName>();
            clientPortals.set(current, portals);
          }
          portals.add(portal);
        }

        for (const spec of info.importSpecs) {
          const resolved = resolveImportToRel(current, spec, knownFiles);
          if (resolved && !visited.has(resolved)) {
            visited.add(resolved);
            queue.push(resolved);
          }
        }
      }
    }

    const portalMaps: Record<PortalName, Record<string, string>> = {
      root: pickClientMessages("vi", PORTAL_SLICES.root),
      auth: pickClientMessages("vi", PORTAL_SLICES.auth),
      candidate: pickClientMessages("vi", PORTAL_SLICES.candidate),
      workspace: pickClientMessages("vi", PORTAL_SLICES.workspace),
      admin: pickClientMessages("vi", PORTAL_SLICES.admin),
      employers: pickClientMessages("vi", PORTAL_SLICES.employers),
    };

    const missingKeys: Array<{ file: string; portal: PortalName; key: string }> = [];
    const missingPrefixes: Array<{ file: string; portal: PortalName; prefix: string }> = [];

    for (const info of fileInfo.values()) {
      if (!info.isClient) {
        continue;
      }
      const refs = extractClientI18nReferences(info.sf);
      if (refs.exactKeys.size === 0 && refs.templatePrefixes.size === 0) {
        continue;
      }

      const portals = clientPortals.get(info.rel) ?? new Set([fallbackPortalForClientFile(info.rel)]);

      for (const portal of portals) {
        const availableMap = portalMaps[portal];
        const availableKeys = Object.keys(availableMap);

        for (const key of refs.exactKeys) {
          if (!Object.prototype.hasOwnProperty.call(availableMap, key)) {
            missingKeys.push({ file: info.rel, portal, key });
          }
        }

        for (const prefix of refs.templatePrefixes) {
          const matched = availableKeys.some((k) => k.startsWith(prefix));
          if (!matched) {
            missingPrefixes.push({ file: info.rel, portal, prefix });
          }
        }
      }
    }

    expect(missingKeys).toEqual([]);
    expect(missingPrefixes).toEqual([]);
  });

  it("keeps ROOT_CLIENT_NAMESPACES serialized VI payload <= 95 KB and maintains exact VI/EN key parity", () => {
    const viSlice = pickClientMessages("vi", ROOT_CLIENT_NAMESPACES);
    const enSlice = pickClientMessages("en", ROOT_CLIENT_NAMESPACES);

    const viBytes = Buffer.byteLength(JSON.stringify(viSlice), "utf8");
    const enBytes = Buffer.byteLength(JSON.stringify(enSlice), "utf8");

    expect(viBytes).toBeGreaterThan(20 * 1024);
    expect(viBytes).toBeLessThanOrEqual(95 * 1024);
    expect(enBytes).toBeGreaterThan(15 * 1024);
    expect(Object.keys(viSlice).sort()).toEqual(Object.keys(enSlice).sort());
  });

  it("merges parent + overlay namespaces cleanly in LocaleNamespaceProvider and interpolates {params} identically to translate()", () => {
    const rootEn = pickClientMessages("en", ["common", "nav", "jobs"]);
    const adminEn = pickClientMessages("en", ["adminUi", "adminOps"]);

    function Probe() {
      const t = useT();
      return React.createElement(
        "div",
        null,
        React.createElement("span", { "data-testid": "parent-key" }, t("nav.jobs")),
        React.createElement(
          "span",
          { "data-testid": "param-key" },
          t("jobs.resultsCount", { count: 42 })
        ),
        React.createElement(
          "span",
          { "data-testid": "overlay-key" },
          t("adminUi.roleSuperAdmin")
        ),
        React.createElement("span", { "data-testid": "override-key" }, t("common.brand"))
      );
    }

    render(
      React.createElement(
        LocaleProvider,
        { initialLocale: "en", messages: rootEn },
        React.createElement(
          LocaleNamespaceProvider,
          { messages: { ...adminEn, "common.brand": "VN.ITJobs Admin Override" } },
          React.createElement(Probe)
        )
      )
    );

    expect(screen.getByTestId("parent-key")).toHaveTextContent(translate("en", "nav.jobs"));
    expect(screen.getByTestId("param-key")).toHaveTextContent(
      translate("en", "jobs.resultsCount", { count: 42 })
    );
    expect(screen.getByTestId("overlay-key")).toHaveTextContent(
      translate("en", "adminUi.roleSuperAdmin")
    );
    expect(screen.getByTestId("override-key")).toHaveTextContent("VN.ITJobs Admin Override");

    // Verify O(1) createTranslatorFromMap matches translate() for both locales and guards prototype keys
    const viMap = pickClientMessages("vi", ["jobs", "adminFull"]);
    const tVi = createTranslatorFromMap(viMap);
    expect(tVi("jobs.resultsCount", { count: 7 })).toBe(
      translate("vi", "jobs.resultsCount", { count: 7 })
    );
    expect(tVi("adminFull.job.hiredSummary", { hired: 2, headcount: 5 })).toBe(
      translate("vi", "adminFull.job.hiredSummary", { hired: 2, headcount: 5 })
    );
    expect(tVi("toString" as MessageKey)).toBe("toString");
    expect(tVi("constructor" as MessageKey)).toBe("constructor");
  });
});
