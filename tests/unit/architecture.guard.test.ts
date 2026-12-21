/**
 * GiaKietDev Studio — Static Architecture Guardrails (`architecture.guard.test.ts`)
 *
 * Deterministic, zero-network static checks that run in milliseconds under CI
 * to prevent recurring SEO, security, serverless timeout, pooling, and RPC boundary regressions:
 *
 * - PM-001: Root `src/app/layout.tsx` (or `app/layout.tsx`) must not declare
 *           `alternates.canonical` or `openGraph.url`.
 * - PM-005: Public docs (`AGENTS.md`, `README.md`, `SECURITY.md`, and `docs/` Markdown files)
 *           plus this file's header comment must not leak local-only workflow files, legacy handles,
 *           or workstation file paths.
 * - PM-007: `@google/genai` factories and runtime calls must configure a bounded timeout
 *           (`<= 10000ms` when numeric), real timer backing for `Promise.race`, and bounded
 *           retry policy (`retryOptions: { attempts: 1 }` / `maxRetries: 0`).
 * - PM-008: SQL migrations and RLS scripts must not hardcode `public.unaccent(`,
 *           `public.similarity(`, or `public.gin_trgm_ops`.
 * - PM-010: Source code must not pair `Authorization: Bearer` with Supabase `sb_secret_`
 *           opaque keys without a local explicit JWT format guard at the call site.
 * - PM-011: `postgres.js` (`postgres`) clients must disable prepared statements (`prepare: false`)
 *           and must not be paired with Supavisor Transaction Pooler (`:6543` / `pooler.supabase.com`)
 *           where extended-query pipelining hangs serverless functions (`SQLSTATE 57014`).
 * - PM-013: Exported Next.js `"use server"` Server Actions must not accept internal DI/`options`
 *           parameters, non-serializable callbacks/runtime clients, variadic rest args, or > 3 args.
 *
 * Drop-in Usage (Vitest repos):
 *   Copy to `tests/unit/architecture.guard.test.ts` and run `pnpm test` / `npx vitest run`.
 *
 * Optional override for scanning another repository path (read-only):
 *   Set `GUARD_REPO_ROOT="/path/to/repo"`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

export type GuardRuleId =
  | "PM-001"
  | "PM-005"
  | "PM-007"
  | "PM-008"
  | "PM-010"
  | "PM-011"
  | "PM-013";

export interface GuardViolation {
  ruleId: GuardRuleId;
  file: string;
  line: number;
  message: string;
}

const MAX_GEMINI_TIMEOUT_MS = 10_000;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".vercel",
  "dist",
  "build",
  "out",
  "coverage",
  "playwright-report",
  "test-results",
  "__tests__",
]);

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

function toPosixRelative(repoRoot: string, absPath: string): string {
  return path.relative(repoRoot, absPath).replace(/\\/g, "/");
}

function normalizePathKey(absPath: string): string {
  const resolved = path.resolve(absPath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

function walkFiles(
  rootDir: string,
  predicate: (absPath: string, entryName: string) => boolean,
  out: string[] = []
): string[] {
  if (!fs.existsSync(rootDir)) return out;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkFiles(full, predicate, out);
      }
    } else if (entry.isFile() && predicate(full, entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function isProductionSourceFile(absPath: string, entryName: string): boolean {
  const ext = path.extname(entryName).toLowerCase();
  if (!CODE_EXTENSIONS.has(ext)) return false;
  if (/\.(test|spec|d)\.[^.]+$/i.test(entryName)) return false;
  if (/[\\/](tests?|e2e|__tests__|__mocks__)[\\/]/i.test(absPath)) return false;
  return true;
}

/**
 * Collects production JS/TS source files across all standard app, monorepo, and
 * edge-function roots without returning early when `src/` exists.
 */
export function collectSourceFiles(repoRoot: string): string[] {
  const sourceRoots = [
    "src",
    "app",
    "lib",
    "pages",
    "server",
    "apps",
    "packages",
    path.join("supabase", "functions"),
  ];
  const results: string[] = [];
  const seen = new Set<string>();

  for (const relRoot of sourceRoots) {
    const absRoot = path.join(repoRoot, relRoot);
    if (!fs.existsSync(absRoot)) continue;
    for (const filePath of walkFiles(absRoot, isProductionSourceFile)) {
      const key = normalizePathKey(filePath);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(filePath);
    }
  }

  return results;
}

/**
 * Lexer-level JS/TS comment stripper and optional string/regex body masker.
 * Handles nested template literal `${ ... }` interpolations properly and preserves
 * exact 1-to-1 character offsets and line numbers.
 */
function scanJsSource(source: string, options: { maskStrings: boolean }): string {
  const { maskStrings } = options;
  const out: string[] = [];
  const len = source.length;
  let i = 0;
  let prevNonWs = "";
  const templateBraceDepths: number[] = [];

  const emitMasked = (ch: string) => {
    out.push(ch === "\n" ? "\n" : " ");
  };

  const scanTemplateChunk = () => {
    while (i < len) {
      const c = source.charAt(i);
      if (c === "\\" && i + 1 < len) {
        const escaped = source.charAt(i + 1);
        if (maskStrings) {
          emitMasked(c);
          emitMasked(escaped);
        } else {
          out.push(c, escaped);
        }
        i += 2;
        continue;
      }
      if (c === "$" && source[i + 1] === "{") {
        out.push("$", "{");
        templateBraceDepths.push(0);
        prevNonWs = "{";
        i += 2;
        return;
      }
      if (c === "`") {
        out.push("`");
        prevNonWs = "`";
        i += 1;
        return;
      }
      if (maskStrings) emitMasked(c);
      else out.push(c);
      i += 1;
    }
  };

  while (i < len) {
    const ch = source.charAt(i);
    const next = source[i + 1];

    // Single-line comment
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out.push(source[i] === "\n" ? "\n" : " ");
        i += 1;
      }
      if (i < len) {
        out.push(" ", " ");
        i += 2;
      }
      continue;
    }

    // Regex literal heuristic so `/https:\/\//` is not misread as `//` comment
    if (
      ch === "/" &&
      next !== "/" &&
      next !== "*" &&
      (!prevNonWs || "=(,:![!&|?{};\n".includes(prevNonWs))
    ) {
      let probe = i + 1;
      let inClass = false;
      let closed = false;
      while (probe < len && source[probe] !== "\n") {
        const c = source[probe];
        if (c === "\\") {
          probe += 2;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          closed = true;
          probe += 1;
          break;
        }
        probe += 1;
      }
      if (closed) {
        if (maskStrings) {
          out.push("/");
          for (let k = i + 1; k < probe - 1; k += 1) emitMasked(source.charAt(k));
          out.push("/");
        } else {
          out.push(source.slice(i, probe));
        }
        prevNonWs = "/";
        i = probe;
        continue;
      }
    }

    // Single / double quoted string literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out.push(quote);
      i += 1;
      while (i < len) {
        const c = source.charAt(i);
        if (c === "\\" && i + 1 < len) {
          const escaped = source.charAt(i + 1);
          if (maskStrings) {
            emitMasked(c);
            emitMasked(escaped);
          } else {
            out.push(c, escaped);
          }
          i += 2;
          continue;
        }
        if (c === quote) {
          out.push(quote);
          i += 1;
          break;
        }
        if (maskStrings) emitMasked(c);
        else out.push(c);
        i += 1;
      }
      prevNonWs = quote;
      continue;
    }

    // Template literal with nested `${ ... }` interpolation support
    if (ch === "`") {
      out.push("`");
      i += 1;
      scanTemplateChunk();
      continue;
    }

    // Track braces inside template literal `${ ... }` expressions
    if (ch === "{" && templateBraceDepths.length > 0) {
      const lastIdx = templateBraceDepths.length - 1;
      templateBraceDepths[lastIdx] = (templateBraceDepths[lastIdx] ?? 0) + 1;
    } else if (ch === "}" && templateBraceDepths.length > 0) {
      const lastIdx = templateBraceDepths.length - 1;
      const top = templateBraceDepths[lastIdx] ?? 0;
      if (top === 0) {
        templateBraceDepths.pop();
        out.push("}");
        i += 1;
        scanTemplateChunk();
        continue;
      }
      templateBraceDepths[lastIdx] = top - 1;
    }

    out.push(ch);
    if (ch !== " " && ch !== "\t" && ch !== "\r") {
      prevNonWs = ch;
    }
    i += 1;
  }

  return out.join("");
}

/**
 * Strips JS/TS `//` and `/* ... *\/` comments while preserving string/template literals
 * and exact line numbers (non-newline comment characters are replaced with spaces).
 */
export function stripJsComments(source: string): string {
  return scanJsSource(source, { maskStrings: false });
}

/**
 * Masks JS/TS comments, string/template raw chunks, and regex literal interiors with spaces
 * while preserving exact 1-to-1 offsets, line numbers, and `${ ... }` expressions.
 */
export function maskJsStringsAndComments(source: string): string {
  return scanJsSource(source, { maskStrings: true });
}

/**
 * Strips SQL `-- ...` and nested `/* ... *\/` comments while preserving single-quoted strings,
 * scanning inside `$$ ... $$` function bodies, and maintaining exact line numbers.
 */
export function stripSqlComments(source: string): string {
  const out: string[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source.charAt(i);
    const next = source[i + 1];

    // SQL single-line comment `-- ...`
    if (ch === "-" && next === "-") {
      while (i < len && source[i] !== "\n") {
        out.push(" ");
        i += 1;
      }
      continue;
    }

    // SQL block comment `/* ... */` (supports PostgreSQL nested block comments)
    if (ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      let depth = 1;
      while (i < len && depth > 0) {
        if (source[i] === "/" && source[i + 1] === "*") {
          depth += 1;
          out.push(" ", " ");
          i += 2;
          continue;
        }
        if (source[i] === "*" && source[i + 1] === "/") {
          depth -= 1;
          out.push(" ", " ");
          i += 2;
          continue;
        }
        out.push(source[i] === "\n" ? "\n" : " ");
        i += 1;
      }
      continue;
    }

    // SQL single-quoted literal `'...'` (escaped via `''`)
    if (ch === "'") {
      out.push(ch);
      i += 1;
      while (i < len) {
        const c = source.charAt(i);
        if (c === "'" && source[i + 1] === "'") {
          out.push("''");
          i += 2;
          continue;
        }
        out.push(c);
        i += 1;
        if (c === "'") {
          break;
        }
      }
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

/**
 * Finds the matching closing index for `openChar`/`closeChar` on already-masked JS code.
 */
function findMatchingDelimiter(
  maskedCode: string,
  openIdx: number,
  openChar: string,
  closeChar: string
): number {
  let depth = 0;
  for (let i = openIdx; i < maskedCode.length; i += 1) {
    const ch = maskedCode[i];
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return maskedCode.length - 1;
}

/**
 * Splits a comma-separated list (e.g., function arguments or parameters) at top-level commas,
 * ignoring commas nested inside `()`, `{}`, `[]`, or TypeScript `<>` generics.
 */
function splitTopLevelCommas(slice: string): string[] {
  const parts: string[] = [];
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;
  let start = 0;

  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice.charAt(i);
    const prev = i > 0 ? slice.charAt(i - 1) : "";
    const next = i + 1 < slice.length ? slice.charAt(i + 1) : "";

    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "<" && next !== "=") angleDepth += 1;
    else if (ch === ">" && prev !== "=") angleDepth = Math.max(0, angleDepth - 1);
    else if (
      ch === "," &&
      parenDepth === 0 &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      parts.push(slice.slice(start, i));
      start = i + 1;
    }
  }

  const tail = slice.slice(start);
  if (tail.trim().length > 0) {
    parts.push(tail);
  }
  return parts;
}

/**
 * Masks characters inside nested `{ ... }` or `[ ... ]` inside an already-masked
 * object literal block `{ ... }` so top-level property checks do not match nested
 * objects (e.g., `openGraph: { images: [{ url: "/og.png" }] }`).
 * Preserves 1-to-1 character offsets and line numbers.
 */
function maskNestedObjectContent(block: string): string {
  const out: string[] = [];
  let braceDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < block.length; i += 1) {
    const ch = block.charAt(i);
    if (ch === "{") {
      braceDepth += 1;
      out.push(braceDepth === 1 && bracketDepth === 0 ? ch : " ");
      continue;
    }
    if (ch === "}") {
      const keep = braceDepth === 1 && bracketDepth === 0;
      braceDepth = Math.max(0, braceDepth - 1);
      out.push(keep ? ch : " ");
      continue;
    }
    if (ch === "[") {
      bracketDepth += 1;
      out.push(" ");
      continue;
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      out.push(" ");
      continue;
    }

    if (braceDepth === 1 && bracketDepth === 0) {
      out.push(ch);
    } else {
      out.push(ch === "\n" ? "\n" : " ");
    }
  }

  return out.join("");
}

interface ForbiddenMetadataProp {
  parent: string;
  prop: string;
  literalMsg: string;
  assignMsg: string;
}

function scanLayoutForForbiddenProp(
  rel: string,
  code: string,
  masked: string,
  rule: ForbiddenMetadataProp,
  violations: GuardViolation[]
): void {
  const { parent, prop, literalMsg, assignMsg } = rule;
  const seenBraceIndices = new Set<number>();

  // 1. Object literals: `<parent>: { ... }`, `const <parent> = { ... }`, `const <parent>: T = { ... }`
  const blockRes = [
    new RegExp(`\\b${parent}\\s*:\\s*\\{`, "g"),
    new RegExp(`\\b${parent}(?:\\s*:\\s*[^=;\\n{]+)?\\s*=\\s*\\{`, "g"),
  ];
  const unquotedRe = new RegExp(`(?:[{,]\\s*)${prop}\\s*(?::|,|\\})`);
  const quotedRe = new RegExp(`(?:[{,]\\s*)["']${prop}["']\\s*:`);

  for (const re of blockRes) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(masked)) !== null) {
      const braceIdx = match.index + match[0].length - 1;
      if (seenBraceIndices.has(braceIdx)) continue;
      seenBraceIndices.add(braceIdx);

      const closeIdx = findMatchingDelimiter(masked, braceIdx, "{", "}");
      const topLevelMasked = maskNestedObjectContent(masked.slice(braceIdx, closeIdx + 1));
      const topLevelCode = maskNestedObjectContent(code.slice(braceIdx, closeIdx + 1));
      const hit = unquotedRe.exec(topLevelMasked) ?? quotedRe.exec(topLevelCode);
      if (hit && hit.index !== undefined) {
        const keyOffset = hit[0].indexOf(prop);
        violations.push({
          ruleId: "PM-001",
          file: rel,
          line: lineNumberAt(code, braceIdx + hit.index + Math.max(0, keyOffset)),
          message: literalMsg,
        });
      }
    }
  }

  // 2. Imperative assignments: `<parent>.<prop> = ...` or `<parent>["<prop>"] = ...`
  const dotAssignRe = new RegExp(`\\b${parent}\\s*\\.\\s*${prop}\\s*=`, "g");
  let match: RegExpExecArray | null;
  while ((match = dotAssignRe.exec(masked)) !== null) {
    violations.push({
      ruleId: "PM-001",
      file: rel,
      line: lineNumberAt(code, match.index),
      message: assignMsg,
    });
  }

  const bracketAssignRe = new RegExp(`\\b${parent}\\s*\\[\\s*["']${prop}["']\\s*\\]\\s*=`, "g");
  while ((match = bracketAssignRe.exec(code)) !== null) {
    violations.push({
      ruleId: "PM-001",
      file: rel,
      line: lineNumberAt(code, match.index),
      message: assignMsg,
    });
  }
}

/**
 * PM-001: Root `src/app/layout.tsx` (or `app/layout.tsx`) must NOT declare
 * `alternates.canonical` OR `openGraph.url`.
 */
export function checkPm001RootLayoutCanonical(repoRoot: string): GuardViolation[] {
  const candidates = [
    path.join(repoRoot, "src", "app", "layout.tsx"),
    path.join(repoRoot, "src", "app", "layout.ts"),
    path.join(repoRoot, "src", "app", "layout.jsx"),
    path.join(repoRoot, "src", "app", "layout.js"),
    path.join(repoRoot, "app", "layout.tsx"),
    path.join(repoRoot, "app", "layout.ts"),
    path.join(repoRoot, "app", "layout.jsx"),
    path.join(repoRoot, "app", "layout.js"),
  ];

  const violations: GuardViolation[] = [];

  const forbiddenProps: ForbiddenMetadataProp[] = [
    {
      parent: "alternates",
      prop: "canonical",
      literalMsg:
        "Root layout must not set `alternates.canonical` (child routes inherit it via Next.js shallow merge). Keep only `metadataBase` in root layout and set canonical per route `page.tsx`.",
      assignMsg:
        "Root layout must not assign `alternates.canonical`. Declare canonical URLs on individual route pages instead.",
    },
    {
      parent: "openGraph",
      prop: "url",
      literalMsg:
        "Root layout must not set `openGraph.url` (child routes inherit it via Next.js shallow merge). Keep only `metadataBase` in root layout and set `openGraph.url` per route `page.tsx`.",
      assignMsg:
        "Root layout must not assign `openGraph.url`. Declare OpenGraph URLs on individual route pages instead.",
    },
  ];

  for (const layoutPath of candidates) {
    if (!fs.existsSync(layoutPath)) continue;
    const raw = fs.readFileSync(layoutPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, layoutPath);

    for (const rule of forbiddenProps) {
      scanLayoutForForbiddenProp(rel, code, masked, rule, violations);
    }
  }

  return violations;
}

/**
 * Extracts only the leading `/** ... *\/` file header comment block (if present).
 */
function extractLeadingHeaderComment(source: string): string {
  const match = /^\s*\/\*[\s\S]*?\*\//.exec(source);
  return match ? match[0] : "";
}

/**
 * PM-005: Public documentation (`AGENTS.md`, `README.md`, `SECURITY.md`, and `docs/` Markdown
 * files excluding local-only `LEAD_*.md`) and this guardrail file's header comment must not leak
 * local-only workflow names, legacy handles, or Windows workstation paths.
 */
export function checkPm005PublicDocsHygiene(repoRoot: string): GuardViolation[] {
  const candidateFiles = new Set<string>();
  for (const topLevel of ["AGENTS.md", "README.md", "SECURITY.md"]) {
    const abs = path.join(repoRoot, topLevel);
    if (fs.existsSync(abs)) {
      candidateFiles.add(abs);
    }
  }

  const docsDir = path.join(repoRoot, "docs");
  for (const abs of walkFiles(docsDir, (_p, name) => {
    if (!name.toLowerCase().endsWith(".md")) return false;
    // Exclude local-only gitignored workflow files if present on developer disk
    if (/^LEAD_.*\.md$/i.test(name)) return false;
    return true;
  })) {
    candidateFiles.add(abs);
  }

  // Construct detection regexes dynamically so this test file never self-triggers
  const forbiddenPatterns: Array<{ regex: RegExp; label: string }> = [
    {
      regex: new RegExp(`\\b${"LEAD_"}(?:${"STATUS"}|${"PLAYBOOK"})(?:\\.md)?\\b`, "i"),
      label: "local-only workflow doc reference",
    },
    {
      regex: new RegExp(`\\b${"giakiet"}${"22102006"}\\b`, "i"),
      label: "legacy GitHub handle (use `giakietdev`)",
    },
    {
      regex: new RegExp(`[A-Za-z]:\\\\${"Desktop"}\\\\`, "i"),
      label: "local Windows Desktop path",
    },
    {
      regex: new RegExp(`\\\\${"_HQ"}\\\\`, "i"),
      label: "local workstation HQ path",
    },
  ];

  const violations: GuardViolation[] = [];

  const scanText = (absPath: string, text: string) => {
    const lines = text.split(/\r?\n/);
    const rel = toPosixRelative(repoRoot, absPath);
    lines.forEach((lineText, idx) => {
      for (const { regex, label } of forbiddenPatterns) {
        if (regex.test(lineText)) {
          violations.push({
            ruleId: "PM-005",
            file: rel,
            line: idx + 1,
            message: `Public documentation must not leak ${label}.`,
          });
        }
      }
    });
  };

  for (const absPath of candidateFiles) {
    scanText(absPath, fs.readFileSync(absPath, "utf8"));
  }

  // Also scan the leading header comment of `tests/unit/architecture.guard.test.ts` (or `tests/architecture.guard.test.ts`)
  for (const guardRel of [
    path.join("tests", "unit", "architecture.guard.test.ts"),
    path.join("tests", "architecture.guard.test.ts"),
  ]) {
    const guardFile = path.join(repoRoot, guardRel);
    if (!fs.existsSync(guardFile)) continue;
    const header = extractLeadingHeaderComment(fs.readFileSync(guardFile, "utf8"));
    if (header) {
      scanText(guardFile, header);
    }
  }

  return violations;
}

/**
 * Evaluates a simple numeric literal or product expression (`60_000`, `60 * 1000`, `1e5`).
 */
function parseSimpleNumericMs(rawExpr: string): number | null {
  const cleaned = rawExpr.replace(/_/g, "").trim();
  const productMatch = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*\*\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i.exec(
    cleaned
  );
  if (productMatch && productMatch[1] && productMatch[2]) {
    const value = Number(productMatch[1]) * Number(productMatch[2]);
    return Number.isFinite(value) ? value : null;
  }
  const singleMatch = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.exec(cleaned);
  if (!singleMatch) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/**
 * Detects an out-of-range numeric timeout (`<= 0` or `> MAX_GEMINI_TIMEOUT_MS`) inside a snippet.
 */
function findInvalidNumericTimeout(
  maskedSlice: string,
  maxMs: number = MAX_GEMINI_TIMEOUT_MS
): { offset: number; value: number } | null {
  const numericPatterns = [
    /\btimeout(?:_ms|Ms)?\s*:\s*(-?\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\*\s*\d[\d_]*)?)/gi,
    /\bAbortSignal\s*\.\s*timeout\s*\(\s*(-?\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\*\s*\d[\d_]*)?)\s*\)/gi,
    /\b(?:setTimeout|getGeminiRequestOptions)\s*\([^)]*,\s*(-?\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\*\s*\d[\d_]*)?)\s*\)/gi,
    /\bgetGeminiRequestOptions\s*\(\s*(-?\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\*\s*\d[\d_]*)?)\s*\)/gi,
    /\b(?:with|raceWith|runWith|executeWith)Timeout\s*\([^,]+,\s*(-?\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*\*\s*\d[\d_]*)?)\s*[,)]/gi,
  ];

  for (const re of numericPatterns) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(maskedSlice)) !== null) {
      const expr = match[1];
      if (!expr) continue;
      const ms = parseSimpleNumericMs(expr);
      if (ms !== null && (ms <= 0 || ms > maxMs)) {
        return { offset: match.index, value: ms };
      }
    }
  }

  return null;
}

/**
 * Verifies that a `Promise.race(...)` call is backed by an actual timer/timeout signal
 * (`setTimeout`, `AbortSignal.timeout`, or a timeout helper/promise defined nearby)
 * and that any numeric timer literal does not exceed `MAX_GEMINI_TIMEOUT_MS`.
 */
function evaluatePromiseRaceTimeout(
  masked: string,
  openIdx: number,
  closeIdx: number
): { hasTimer: boolean; invalidTimeout: { offset: number; value: number } | null } {
  const raceSlice = masked.slice(openIdx, closeIdx + 1);
  const directTimerRe =
    /\bsetTimeout\s*\(|\bAbortSignal\s*\.\s*timeout\s*\(|\b(?:create|make|rejectAfter|with|raceWith)?Timeout\w*\s*\(/i;

  if (directTimerRe.test(raceSlice)) {
    return {
      hasTimer: true,
      invalidTimeout: findInvalidNumericTimeout(raceSlice),
    };
  }

  // Support pre-declared timeout promise/signal in the same function scope (e.g. `const timeoutPromise = new Promise((_, rej) => setTimeout(..., ms)); Promise.race([op, timeoutPromise])`)
  const mentionsTimeoutIdent = /\b\w*(?:timeout|deadline|timer|abort)\w*\b/i.test(raceSlice);
  if (!mentionsTimeoutIdent) {
    return { hasTimer: false, invalidTimeout: null };
  }

  const contextStart = Math.max(0, openIdx - 800);
  const preceding = masked.slice(contextStart, openIdx);
  const hasTimerInScope =
    /\bsetTimeout\s*\(|\bAbortSignal\s*\.\s*timeout\s*\(|\bAbortController\b|\btimeout(?:_ms|Ms)\b/.test(
      preceding
    );

  if (!hasTimerInScope) {
    return { hasTimer: false, invalidTimeout: null };
  }

  const invalidInPreceding = findInvalidNumericTimeout(preceding);
  return {
    hasTimer: true,
    invalidTimeout: invalidInPreceding
      ? { offset: contextStart + invalidInPreceding.offset - openIdx, value: invalidInPreceding.value }
      : null,
  };
}

function hasInteractionsBoundedRetry(maskedArgs: string, codeArgs: string): boolean {
  if (/\bmaxRetries\s*:\s*0\b/.test(maskedArgs)) return true;
  if (/\bgetGeminiRequestOptions\s*\(/.test(maskedArgs)) return true;

  const retriesPropRe = /\bretries\s*:\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = retriesPropRe.exec(maskedArgs)) !== null) {
    const braceStart = match.index + match[0].length - 1;
    const braceEnd = findMatchingDelimiter(maskedArgs, braceStart, "{", "}");
    const retriesBlock = codeArgs.slice(braceStart, braceEnd + 1);
    if (/\bstrategy\s*:\s*["']none["']/.test(retriesBlock)) {
      return true;
    }
  }
  return false;
}

/**
 * PM-007: Every `@google/genai` runtime API call and client factory must configure a
 * bounded timeout (`<= 10000ms` when numeric), real timer backing for `Promise.race`,
 * bounded constructor retry policy (`retryOptions: { attempts: 1 }` or `0`), and
 * explicit retry opt-out on `.interactions.create(...)` (`maxRetries: 0`,
 * `retries: { strategy: "none" }`, or `getGeminiRequestOptions(...)`).
 */
export function checkPm007GeminiTimeout(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const callTimeoutConfigRe =
    /\bAbortSignal\b|\bAbortController\b|\bgetGeminiRequestOptions\s*\(|\btimeout(?:_ms|Ms)?\s*(?::|,|\})|\b(?:abortSignal|signal)\s*(?::|,|\})/;
  const explicitWrapperRe = /\b(?:with|raceWith|runWith|executeWith)Timeout\s*\(/g;
  const promiseRaceRe = /\bPromise\s*\.\s*race\s*\(/g;
  const ctorRe = /\bnew\s+GoogleGenAI\s*\(/g;
  const retryOptionsRe = /\bretryOptions\s*:\s*\{[^}]*\battempts\s*:\s*(?:0|1)\b/;
  const interactionsCallPrefixRe = /^\.\s*interactions\s*\.\s*create\s*\(/;
  const specificApiCallRe =
    /\.\s*interactions\s*\.\s*create\s*\(|\.\s*models\s*\.\s*(?:generateContent|generateContentStream|embedContent|generateImages|generateVideos)\s*\(/g;
  const chatsCallRe = /\.\s*chats\s*\.\s*create\s*\(/g;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);

    const mentionsGenAi = /["']@google\/genai["']/.test(code) || /\bGoogleGenAI\b/.test(masked);

    // 1. Collect verified timeout wrapper spans (explicit `*Timeout(...)` and timer-backed `Promise.race(...)`)
    interface WrapperSpan {
      start: number;
      end: number;
      invalidTimeout: { index: number; value: number } | null;
    }
    const wrapperSpans: WrapperSpan[] = [];
    let match: RegExpExecArray | null;

    explicitWrapperRe.lastIndex = 0;
    while ((match = explicitWrapperRe.exec(masked)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
      const fullSlice = masked.slice(match.index, closeIdx + 1);
      const invalid = findInvalidNumericTimeout(fullSlice);
      wrapperSpans.push({
        start: openIdx,
        end: closeIdx,
        invalidTimeout: invalid ? { index: match.index + invalid.offset, value: invalid.value } : null,
      });
    }

    promiseRaceRe.lastIndex = 0;
    while ((match = promiseRaceRe.exec(masked)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
      const evalResult = evaluatePromiseRaceTimeout(masked, openIdx, closeIdx);
      if (evalResult.hasTimer) {
        wrapperSpans.push({
          start: openIdx,
          end: closeIdx,
          invalidTimeout: evalResult.invalidTimeout
            ? {
                index: Math.max(0, openIdx + evalResult.invalidTimeout.offset),
                value: evalResult.invalidTimeout.value,
              }
            : null,
        });
      }
    }

    // 2. Inspect `new GoogleGenAI(...)` constructors for bounded timeout (<= 10000ms) AND `retryOptions: { attempts: 1 }`
    const ctors: Array<{
      index: number;
      hasTimeout: boolean;
      hasBoundedRetry: boolean;
      invalidTimeout: { index: number; value: number } | null;
    }> = [];
    ctorRe.lastIndex = 0;
    while ((match = ctorRe.exec(masked)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
      const ctorArgs = masked.slice(openIdx, closeIdx + 1);
      const invalid = findInvalidNumericTimeout(ctorArgs);
      ctors.push({
        index: match.index,
        hasTimeout: callTimeoutConfigRe.test(ctorArgs) && invalid === null,
        hasBoundedRetry: retryOptionsRe.test(ctorArgs),
        invalidTimeout: invalid ? { index: openIdx + invalid.offset, value: invalid.value } : null,
      });
    }

    // Always flag explicit out-of-range numeric timeouts on constructors immediately
    for (const ctor of ctors) {
      if (ctor.invalidTimeout) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, ctor.invalidTimeout.index),
          message: `\`new GoogleGenAI(...)\` configures timeout ${ctor.invalidTimeout.value}ms which exceeds the serverless bound (must be 1..${MAX_GEMINI_TIMEOUT_MS}ms).`,
        });
      }
    }

    const allClientsHaveDefaultTimeoutAndRetry =
      ctors.length > 0 && ctors.every((c) => c.hasTimeout && c.hasBoundedRetry);

    // 3. Collect all runtime API invocations in the file
    const apiCalls: Array<{ index: number; openIdx: number; isInteractionsCreate: boolean }> = [];
    specificApiCallRe.lastIndex = 0;
    while ((match = specificApiCallRe.exec(masked)) !== null) {
      apiCalls.push({
        index: match.index,
        openIdx: match.index + match[0].length - 1,
        isInteractionsCreate: interactionsCallPrefixRe.test(match[0]),
      });
    }
    if (mentionsGenAi) {
      chatsCallRe.lastIndex = 0;
      while ((match = chatsCallRe.exec(masked)) !== null) {
        apiCalls.push({
          index: match.index,
          openIdx: match.index + match[0].length - 1,
          isInteractionsCreate: false,
        });
      }
    }

    // Always verify constructor retry policy (even when file also contains API calls)
    // and require bounded default timeout on standalone factories.
    for (const ctor of ctors) {
      if (ctor.invalidTimeout) continue; // Already reported above
      if (apiCalls.length === 0 && (!ctor.hasTimeout || !ctor.hasBoundedRetry)) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, ctor.index),
          message:
            "`new GoogleGenAI(...)` client factory must configure BOTH a bounded timeout (`httpOptions: { timeout }` <= 10000ms) AND `retryOptions: { attempts: 1 }` to prevent serverless retry storms.",
        });
      } else if (!ctor.hasBoundedRetry) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, ctor.index),
          message:
            "`new GoogleGenAI(...)` must configure `httpOptions: { retryOptions: { attempts: 1 } }` (or `attempts: 0`) even when calls in the same file pass per-call timeouts, to prevent silent SDK retry storms.",
        });
      }
    }

    // 4. Verify each API call site individually
    for (const call of apiCalls) {
      const closeIdx = findMatchingDelimiter(masked, call.openIdx, "(", ")");
      const argsSlice = masked.slice(call.openIdx, closeIdx + 1);
      const argsCodeSlice = code.slice(call.openIdx, closeIdx + 1);
      const invalidArgTimeout = findInvalidNumericTimeout(argsSlice);

      if (invalidArgTimeout) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, call.openIdx + invalidArgTimeout.offset),
          message: `\`@google/genai\` call configures timeout ${invalidArgTimeout.value}ms which exceeds the serverless bound (must be 1..${MAX_GEMINI_TIMEOUT_MS}ms).`,
        });
        continue;
      }

      const enclosingWrapper = wrapperSpans.find(
        (span) => span.start <= call.index && call.index <= span.end
      );
      if (enclosingWrapper?.invalidTimeout) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, enclosingWrapper.invalidTimeout.index),
          message: `\`@google/genai\` timeout wrapper uses ${enclosingWrapper.invalidTimeout.value}ms which exceeds the serverless bound (must be 1..${MAX_GEMINI_TIMEOUT_MS}ms).`,
        });
        continue;
      }

      const hasTimeout =
        allClientsHaveDefaultTimeoutAndRetry ||
        callTimeoutConfigRe.test(argsSlice) ||
        Boolean(enclosingWrapper);

      if (!hasTimeout) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, call.index),
          message:
            "`@google/genai` runtime call is missing a bounded timeout (<= 10000ms via `httpOptions.timeout` / `timeout` / `withTimeout` / timer-backed `Promise.race`) or `AbortSignal` / `AbortController`. Also configure `retryOptions: { attempts: 1 }` on serverless paths.",
        });
      }

      if (call.isInteractionsCreate && !hasInteractionsBoundedRetry(argsSlice, argsCodeSlice)) {
        violations.push({
          ruleId: "PM-007",
          file: rel,
          line: lineNumberAt(code, call.index),
          message:
            '`@google/genai` `.interactions.create(...)` defaults to `maxRetries: 4` (ignoring constructor `httpOptions.retryOptions`); pass `maxRetries: 0`, `retries: { strategy: "none" }`, or `getGeminiRequestOptions(...)`.',
        });
      }
    }
  }

  return violations;
}

/**
 * PM-008: SQL migration files must not hardcode `public.unaccent(`,
 * `public.similarity(`, or `public.gin_trgm_ops` (Supabase installs extensions
 * into the `extensions` schema, causing SQLSTATE 42883).
 */
export function checkPm008SqlUnaccentSchema(repoRoot: string): GuardViolation[] {
  const migrationRoots = [
    "drizzle",
    path.join("supabase", "migrations"),
    path.join("prisma", "migrations"),
    "migrations",
    "sql",
    path.join("db", "migrations"),
    path.join("src", "db", "migrations"),
    path.join("src", "drizzle"),
  ];

  const sqlFiles = new Set<string>();
  for (const relDir of migrationRoots) {
    const absDir = path.join(repoRoot, relDir);
    for (const f of walkFiles(absDir, (_p, name) => name.toLowerCase().endsWith(".sql"))) {
      sqlFiles.add(f);
    }
  }

  // Also discover monorepo migrations under `apps/*/`, `packages/*/`
  for (const parent of ["apps", "packages"]) {
    const parentAbs = path.join(repoRoot, parent);
    for (const f of walkFiles(parentAbs, (absPath, name) => {
      if (!name.toLowerCase().endsWith(".sql")) return false;
      return /[\\/](drizzle|migrations|sql)[\\/]/i.test(absPath);
    })) {
      sqlFiles.add(f);
    }
  }

  // Also scan `docs/v2/supabase-realtime-rls.sql` when present
  const realtimeRlsSql = path.join(repoRoot, "docs", "v2", "supabase-realtime-rls.sql");
  if (fs.existsSync(realtimeRlsSql)) {
    sqlFiles.add(realtimeRlsSql);
  }

  const violations: GuardViolation[] = [];
  const hardcodedExtensionRe =
    /(?:^|[^\w$"])(?:"public"|public)\s*\.\s*(?:(?:"unaccent"|unaccent)\s*\(|(?:"similarity"|similarity)\s*\(|(?:"gin_trgm_ops"|gin_trgm_ops)\b)/gi;

  for (const absPath of sqlFiles) {
    const raw = fs.readFileSync(absPath, "utf8");
    const sql = stripSqlComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);

    hardcodedExtensionRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = hardcodedExtensionRe.exec(sql)) !== null) {
      const firstChar = match[0][0];
      const offset =
        firstChar === '"' || firstChar === "p" || firstChar === "P" ? match.index : match.index + 1;
      violations.push({
        ruleId: "PM-008",
        file: rel,
        line: lineNumberAt(sql, offset),
        message:
          "Do not hardcode `public.unaccent(`, `public.similarity(`, or `public.gin_trgm_ops` in SQL scripts (fails with SQLSTATE 42883 on Supabase where extensions live in `extensions`). Resolve the extension schema dynamically from `pg_extension`.",
      });
    }
  }

  return violations;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Explicit JWT guard or negated `sb_secret_` check (never treat generic `.split(".")` as a JWT guard)
const VALID_JWT_GUARD_RE =
  /\bisCompactJwtKey\b|\.startsWith\(\s*["']eyJ["']\s*\)|!\s*[\w$.()]+\s*\.startsWith\(\s*["']sb_secret_["']\s*\)/;

/**
 * Collects brace-delimited spans guarded by a valid JWT check (either positive `if (validGuard) { ... }`
 * or the `else { ... }` branch of `if (key.startsWith("sb_secret_")) { ... } else { ... }`).
 */
function collectJwtGuardedBlockSpans(
  code: string,
  masked: string
): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  const ifRe = /\bif\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = ifRe.exec(masked)) !== null) {
    const openParen = match.index + match[0].length - 1;
    const closeParen = findMatchingDelimiter(masked, openParen, "(", ")");
    const cond = code.slice(openParen + 1, closeParen);

    let afterCond = closeParen + 1;
    while (afterCond < masked.length && /\s/.test(masked.charAt(afterCond))) {
      afterCond += 1;
    }
    if (masked.charAt(afterCond) !== "{") continue;

    const closeBrace = findMatchingDelimiter(masked, afterCond, "{", "}");
    const isPositiveSecretCheck =
      /\.startsWith\(\s*["']sb_secret_["']\s*\)/.test(cond) &&
      !/!\s*[\w$.()]+\s*\.startsWith\(\s*["']sb_secret_["']\s*\)/.test(cond);

    if (VALID_JWT_GUARD_RE.test(cond) && !isPositiveSecretCheck) {
      spans.push({ start: afterCond, end: closeBrace });
      continue;
    }

    if (isPositiveSecretCheck) {
      const afterIfTail = masked.slice(closeBrace + 1);
      const elseMatch = /^\s*else\s*\{/.exec(afterIfTail);
      if (elseMatch) {
        const elseOpen = closeBrace + 1 + elseMatch[0].length - 1;
        const elseClose = findMatchingDelimiter(masked, elseOpen, "{", "}");
        spans.push({ start: elseOpen, end: elseClose });
      }
    }
  }

  return spans;
}

/**
 * Checks whether a specific `Bearer` match is guarded locally — never allowing an
 * unrelated guard in another function or earlier statement to exempt this match.
 */
function isBearerLocallyGuarded(
  code: string,
  masked: string,
  matchIndex: number,
  guardedSpans: Array<{ start: number; end: number }>
): boolean {
  // 1. Directly inside a guarded `if (...) { ... }` or `else { ... }` block
  if (guardedSpans.some((span) => span.start <= matchIndex && matchIndex <= span.end)) {
    return true;
  }

  // 2. Same statement (e.g., ternary `isCompactJwtKey(k) ? \`Bearer ${k}\` : ...` or braceless `if (!k.startsWith("sb_secret_")) headers.Authorization = ...`)
  const stmtLookbackStart = Math.max(0, matchIndex - 260);
  const stmtMasked = masked.slice(stmtLookbackStart, matchIndex);
  const lastStmtBoundary = Math.max(stmtMasked.lastIndexOf(";"), stmtMasked.lastIndexOf("}"));
  const sameStmtStart = lastStmtBoundary >= 0 ? stmtLookbackStart + lastStmtBoundary + 1 : stmtLookbackStart;
  const sameStmtCode = code.slice(sameStmtStart, matchIndex);
  if (VALID_JWT_GUARD_RE.test(sameStmtCode)) {
    return true;
  }

  // 3. Same-function early-return / throw guard: `if (key.startsWith("sb_secret_")) return ...;`
  const fnLookbackStart = Math.max(0, matchIndex - 500);
  const fnMasked = masked.slice(fnLookbackStart, matchIndex);
  const fnBoundaryRe = /\b(?:export\s+)?(?:async\s+)?function\b|=>\s*\{/g;
  let lastFnBoundary = -1;
  let fnMatch: RegExpExecArray | null;
  while ((fnMatch = fnBoundaryRe.exec(fnMasked)) !== null) {
    lastFnBoundary = fnMatch.index;
  }
  const scopeStart = lastFnBoundary >= 0 ? fnLookbackStart + lastFnBoundary : fnLookbackStart;
  const scopeCode = code.slice(scopeStart, matchIndex);
  const earlyExitGuardRe =
    /\bif\s*\([^)]*\.startsWith\(\s*["']sb_secret_["']\s*\)[^)]*\)\s*(?:\{[^}]*\b(?:return|throw)\b[^}]*\}|(?:return|throw)\b)/;
  return earlyExitGuardRe.test(scopeCode);
}

/**
 * PM-010: Source code must not pair `Authorization: Bearer` with Supabase `sb_secret_`
 * opaque keys (Supabase 2026 rejects non-JWT `sb_secret_` Bearer tokens with `ERR_JWS_INVALID`).
 * Guards are verified per Bearer match context (no file-wide bypass).
 */
export function checkPm010SupabaseSecretBearer(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const directSecretBearerRes = [
    /\bBearer\s+[^\r\n"'`]*sb_secret_/gi,
    /\bBearer\s+\$\{[^}\r\n]*(?:sb_secret|sbSecret)[^}\r\n]*\}/gi,
    /["'`]Bearer\s+["'`]\s*\+\s*[^;\r\n]*(?:sb_secret|sbSecret)/gi,
  ];

  const invertedGuardRe = /\bif\s*\(\s*[^!()]*\.startsWith\(\s*["']sb_secret_["']\s*\)\s*\)\s*\{/g;
  const authBearerMultilineRe =
    /\bAuthorization\b[\s\S]{0,160}?\bBearer\b|\bheaders\.set\(\s*["']Authorization["']\s*,[\s\S]{0,120}?\bBearer\b/gi;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);
    const reportedLines = new Set<number>();
    const guardedSpans = collectJwtGuardedBlockSpans(code, masked);

    const report = (index: number, message: string) => {
      const line = lineNumberAt(code, index);
      if (reportedLines.has(line)) return;
      reportedLines.add(line);
      violations.push({ ruleId: "PM-010", file: rel, line, message });
    };

    // 1. Direct literal/interpolated `Bearer ... sb_secret_` (always invalid regardless of guards)
    for (const re of directSecretBearerRes) {
      re.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(code)) !== null) {
        report(
          match.index,
          "Do not send Supabase `sb_secret_` opaque keys in `Authorization: Bearer` (triggers `ERR_JWS_INVALID`). Send `apikey` only, and attach `Authorization: Bearer` strictly for legacy 3-segment JWT keys."
        );
      }
    }

    // 2. Inverted guard: `if (key.startsWith("sb_secret_")) { ... Bearer ... }`
    invertedGuardRe.lastIndex = 0;
    let invMatch: RegExpExecArray | null;
    while ((invMatch = invertedGuardRe.exec(code)) !== null) {
      const openBrace = invMatch.index + invMatch[0].length - 1;
      const closeBrace = findMatchingDelimiter(masked, openBrace, "{", "}");
      const branchCode = code.slice(openBrace, closeBrace + 1);
      const bearerInBranch = /\bBearer\b/i.exec(branchCode);
      if (bearerInBranch) {
        report(
          openBrace + bearerInBranch.index,
          "Inverted guard sends `sb_secret_` key inside `Authorization: Bearer`. Only attach `Authorization: Bearer` when the key is NOT `sb_secret_` (i.e. a legacy 3-segment JWT)."
        );
      }
    }

    // 3. Unguarded direct `SUPABASE_SECRET_KEY` in `Bearer` (checked per match context)
    const directEnvBearerRes = [
      /\bBearer\s+\$\{[^}\r\n]*SUPABASE_SECRET_KEY[^}\r\n]*\}/gi,
      /["'`]Bearer\s+["'`]\s*\+\s*[^;\r\n]*\bSUPABASE_SECRET_KEY\b/gi,
    ];
    for (const re of directEnvBearerRes) {
      re.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(code)) !== null) {
        if (isBearerLocallyGuarded(code, masked, match.index, guardedSpans)) continue;
        report(
          match.index,
          "Do not pass `SUPABASE_SECRET_KEY` directly into `Authorization: Bearer` without a local legacy 3-segment JWT guard."
        );
      }
    }

    // 4. Local variables bound to `sb_secret_` or `SUPABASE_SECRET_KEY` passed into unguarded `Bearer`
    const secretVars = new Set<string>();
    const varBindRe =
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*[^;\n]*(?:\bsb_secret_|\bSUPABASE_SECRET_KEY\b)/gi;
    let bindMatch: RegExpExecArray | null;
    while ((bindMatch = varBindRe.exec(code)) !== null) {
      if (bindMatch[1]) {
        secretVars.add(bindMatch[1]);
      }
    }
    const destructureRe =
      /\b(?:const|let|var)\s*\{[^}]*\bSUPABASE_SECRET_KEY(?:\s*:\s*([A-Za-z_$][\w$]*))?[^}]*\}\s*=/g;
    while ((bindMatch = destructureRe.exec(code)) !== null) {
      secretVars.add(bindMatch[1] || "SUPABASE_SECRET_KEY");
    }

    for (const varName of secretVars) {
      const esc = escapeRegExp(varName);
      const varBearerRe = new RegExp(
        `(?:\\bBearer\\s+\\$\\{[^}\\r\\n]*\\b${esc}\\b[^}\\r\\n]*\\}|["'\`]Bearer\\s+["'\`]\\s*\\+\\s*[^;\\r\\n]*\\b${esc}\\b)`,
        "g"
      );
      let match: RegExpExecArray | null;
      while ((match = varBearerRe.exec(code)) !== null) {
        if (isBearerLocallyGuarded(code, masked, match.index, guardedSpans)) continue;
        report(
          match.index,
          `Variable \`${varName}\` holds a Supabase secret key and is sent in unguarded \`Authorization: Bearer\`. Use \`apikey\` for \`sb_secret_\` keys and gate \`Authorization: Bearer\` locally behind a 3-segment JWT check.`
        );
      }
    }

    // 5. Fallback: literal `sb_secret_` paired with unguarded multiline `Authorization` + `Bearer`
    if (/\bsb_secret_/i.test(code)) {
      authBearerMultilineRe.lastIndex = 0;
      let authBearerMatch: RegExpExecArray | null;
      while ((authBearerMatch = authBearerMultilineRe.exec(code)) !== null) {
        if (isBearerLocallyGuarded(code, masked, authBearerMatch.index, guardedSpans)) continue;
        report(
          authBearerMatch.index,
          "File pairs `sb_secret_` with an unguarded `Authorization: Bearer` header. Use `apikey` for `sb_secret_` keys and gate `Authorization: Bearer` locally behind a 3-segment JWT check."
        );
      }
    }
  }

  return violations;
}

/**
 * PM-011: Detect risky `postgres.js` (`postgres`) usage without `prepare: false` or paired
 * with Supavisor Transaction Pooler (`:6543` / `pooler.supabase.com`), where `postgres.js`
 * extended-query pipelining hangs Vercel Serverless functions (`SQLSTATE 57014`).
 * Valid `pg` / `drizzle-orm/node-postgres` Pool setups are unaffected.
 */
export function checkPm011PostgresSupavisorPooling(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const defaultImportRe = /\bimport\s+([A-Za-z_$][\w$]*)\s+from\s+["']postgres["']/g;
  const requireRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*["']postgres["']\s*\)/g;
  const drizzlePostgresJsRe = /from\s+["']drizzle-orm\/postgres-js["']/;
  const supavisorHintRe = /:6543\b|pooler\.supabase\.com|supavisor/i;
  const localOnlyUrlRe = /["'`]postgres(?:ql)?:\/\/[^"'`]*@(?:localhost|127\.0\.0\.1)(?::5432)?\//i;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);

    const postgresIdents = new Set<string>();
    let m: RegExpExecArray | null;

    defaultImportRe.lastIndex = 0;
    while ((m = defaultImportRe.exec(code)) !== null) {
      if (m[1]) postgresIdents.add(m[1]);
    }
    requireRe.lastIndex = 0;
    while ((m = requireRe.exec(code)) !== null) {
      if (m[1]) postgresIdents.add(m[1]);
    }

    const usesDrizzlePostgresJs = drizzlePostgresJsRe.test(code);
    if (postgresIdents.size === 0 && !usesDrizzlePostgresJs) continue;

    const fileMentionsSupavisor = supavisorHintRe.test(code);
    let reportedInFile = false;

    for (const ident of postgresIdents) {
      const callRe = new RegExp(`(?<!\\.)\\b${escapeRegExp(ident)}\\s*\\(`, "g");
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRe.exec(masked)) !== null) {
        const openIdx = callMatch.index + callMatch[0].length - 1;
        const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
        const rawArgs = code.slice(openIdx + 1, closeIdx);
        const maskedArgs = masked.slice(openIdx + 1, closeIdx);
        const argParts = splitTopLevelCommas(maskedArgs);
        const rawArgParts = splitTopLevelCommas(rawArgs);

        const firstRawArg = rawArgParts[0] ?? "";
        const optionsMasked = argParts.length >= 2 ? argParts.slice(1).join(",") : argParts[0] ?? "";
        const hasPrepareFalse = /\bprepare\s*:\s*false\b/.test(optionsMasked);
        const isSupavisorTarget = supavisorHintRe.test(rawArgs) || fileMentionsSupavisor;

        if (isSupavisorTarget) {
          reportedInFile = true;
          violations.push({
            ruleId: "PM-011",
            file: rel,
            line: lineNumberAt(code, callMatch.index),
            message:
              "`postgres.js` extended-query pipelining hangs Supavisor Transaction Pooler (`:6543`, `SQLSTATE 57014`) under concurrent serverless load. Switch to `pg` (`drizzle-orm/node-postgres` `Pool`) with bounded `query_timeout` + `statement_timeout`.",
          });
          continue;
        }

        if (localOnlyUrlRe.test(firstRawArg)) continue;

        if (!hasPrepareFalse) {
          reportedInFile = true;
          violations.push({
            ruleId: "PM-011",
            file: rel,
            line: lineNumberAt(code, callMatch.index),
            message:
              "`postgres.js` client must explicitly set `prepare: false` for transaction pooler safety (and on Vercel + Supavisor `:6543`, prefer `pg` / `drizzle-orm/node-postgres` `Pool` per PM-011).",
          });
        }
      }
    }

    // Also catch `drizzle-orm/postgres-js` paired directly with Supavisor `:6543` even if client comes from helper
    if (!reportedInFile && usesDrizzlePostgresJs && fileMentionsSupavisor) {
      const importMatch = drizzlePostgresJsRe.exec(code);
      violations.push({
        ruleId: "PM-011",
        file: rel,
        line: lineNumberAt(code, importMatch?.index ?? 0),
        message:
          "`drizzle-orm/postgres-js` is incompatible with Supavisor Transaction Pooler (`:6543`) on Vercel Serverless due to `postgres.js` pipelining (`SQLSTATE 57014`). Use `drizzle-orm/node-postgres` (`pg.Pool`) instead.",
      });
    }
  }

  return violations;
}

const UNSAFE_SERVER_ACTION_PARAM_NAME_RE =
  /^(?:options|opts|deps|dependencies|di|ctx|context|services|clients|mocks|testOptions|overrides|clock|now|getNow|db|tx|prisma|redis|aiClient|geminiClient|client|supabase|fetchImpl|bypassCache|skipRateLimit|bypassRateLimit|skipAuth)$/i;

const UNSAFE_SERVER_ACTION_DESTRUCTURED_KEY_RE =
  /\b(?:now|getNow|clock|db|tx|prisma|redis|aiClient|geminiClient|fetchImpl|bypassCache|skipRateLimit|bypassRateLimit|skipAuth|testOptions|deps|dependencies)\b/;

const UNSAFE_SERVER_ACTION_TYPE_RE =
  /=>|\bFunction\b|\b(?:GoogleGenAI|DbInstance|NodePgDatabase|PrismaClient|Pool|PoolClient|SupabaseClient|Redis|AbortSignal|AbortController|NextRequest|Request|Headers)\b|\b\w*(?:ActionOptions|ServiceOptions|DiOptions|TestOptions|Deps|Dependencies)\b/;

/**
 * Splits a single TS parameter string into name-part and optional type-annotation-part
 * (ignoring colons inside object destructuring or default values).
 */
function parseServerActionParam(rawParam: string): {
  isRest: boolean;
  paramName: string;
  destructuredBlock: string | null;
  typeAnnotation: string;
} {
  const trimmed = rawParam.trim();
  const isRest = trimmed.startsWith("...");
  const body = isRest ? trimmed.slice(3).trim() : trimmed;

  // Separate top-level default value `= ...`
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;
  let topColonIdx = -1;
  let topEqualsIdx = -1;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body.charAt(i);
    const prev = i > 0 ? body.charAt(i - 1) : "";
    const next = i + 1 < body.length ? body.charAt(i + 1) : "";

    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "<" && next !== "=") angleDepth += 1;
    else if (ch === ">" && prev !== "=") angleDepth = Math.max(0, angleDepth - 1);
    else if (parenDepth === 0 && braceDepth === 0 && bracketDepth === 0 && angleDepth === 0) {
      if (ch === ":" && topColonIdx === -1 && topEqualsIdx === -1) {
        topColonIdx = i;
      } else if (ch === "=" && next !== ">" && prev !== "=" && topEqualsIdx === -1) {
        topEqualsIdx = i;
      }
    }
  }

  const beforeDefault = topEqualsIdx >= 0 ? body.slice(0, topEqualsIdx) : body;
  const lhs = (topColonIdx >= 0 ? beforeDefault.slice(0, topColonIdx) : beforeDefault)
    .replace(/\?$/, "")
    .trim();
  const typeAnnotation = topColonIdx >= 0 ? beforeDefault.slice(topColonIdx + 1).trim() : "";

  if (lhs.startsWith("{") && lhs.endsWith("}")) {
    return {
      isRest,
      paramName: "",
      destructuredBlock: lhs.slice(1, -1),
      typeAnnotation,
    };
  }

  return {
    isRest,
    paramName: lhs,
    destructuredBlock: null,
    typeAnnotation,
  };
}

/**
 * PM-013: Next.js `"use server"` modules compile every exported function into a public
 * HTTP POST (RSC Flight RPC) endpoint. Exported Server Actions must NOT accept internal
 * DI/`options` parameters, non-serializable callbacks/runtime clients, variadic rest args,
 * or > 3 untrusted parameters. Move test DI into a separate non-`"use server"` `service.ts`.
 */
export function checkPm013ServerActionBoundary(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const moduleUseServerRe = /^\s*["']use server["']\s*;?/;
  const exportFnRe =
    /\bexport\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)?\s*(?:<[^>{}()]*>)?\s*\(/g;
  const exportConstArrowRe =
    /\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s+)?(?:<[^>{}()]*>)?\s*\(/g;
  const exportConstFnExprRe =
    /\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s+)?function(?:\s+[A-Za-z_$][\w$]*)?\s*(?:<[^>{}()]*>)?\s*\(/g;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    if (!moduleUseServerRe.test(code)) continue;

    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);
    const seenOpenParens = new Set<number>();

    const inspectExportedSignature = (
      fnName: string,
      matchIdx: number,
      openParenIdx: number,
      requireArrowAfterClose: boolean
    ) => {
      if (seenOpenParens.has(openParenIdx)) return;
      seenOpenParens.add(openParenIdx);

      const closeParenIdx = findMatchingDelimiter(masked, openParenIdx, "(", ")");
      if (requireArrowAfterClose) {
        const tail = masked.slice(closeParenIdx + 1, closeParenIdx + 240);
        if (!/^\s*(?::[\s\S]*?)?=>/.test(tail)) return;
      }

      const rawParamsSlice = code.slice(openParenIdx + 1, closeParenIdx);
      const maskedParamsSlice = masked.slice(openParenIdx + 1, closeParenIdx);
      if (rawParamsSlice.trim().length === 0) return;

      const params = splitTopLevelCommas(rawParamsSlice);
      const maskedParams = splitTopLevelCommas(maskedParamsSlice);
      const line = lineNumberAt(code, matchIdx);

      if (params.length > 3) {
        violations.push({
          ruleId: "PM-013",
          file: rel,
          line,
          message: `Exported Server Action \`${fnName}\` accepts ${params.length} parameters (> 3). Consolidate into a single Zod-validated payload object (or \`(prevState, formData)\`) and move internal DI to a non-\`"use server"\` service module.`,
        });
        return;
      }

      for (let i = 0; i < params.length; i += 1) {
        const parsed = parseServerActionParam(params[i] ?? "");
        const maskedType = parseServerActionParam(maskedParams[i] ?? "").typeAnnotation;

        if (parsed.isRest) {
          violations.push({
            ruleId: "PM-013",
            file: rel,
            line,
            message: `Exported Server Action \`${fnName}\` uses a variadic rest parameter (\`...${parsed.paramName}\`), bypassing explicit public RPC input boundaries.`,
          });
          return;
        }

        if (parsed.paramName && UNSAFE_SERVER_ACTION_PARAM_NAME_RE.test(parsed.paramName)) {
          violations.push({
            ruleId: "PM-013",
            file: rel,
            line,
            message: `Exported Server Action \`${fnName}\` exposes internal DI/options parameter \`${parsed.paramName}\` on a public RSC Flight RPC endpoint. Move DI into \`service.ts\` without \`"use server"\`.`,
          });
          return;
        }

        if (
          parsed.destructuredBlock &&
          UNSAFE_SERVER_ACTION_DESTRUCTURED_KEY_RE.test(parsed.destructuredBlock)
        ) {
          violations.push({
            ruleId: "PM-013",
            file: rel,
            line,
            message: `Exported Server Action \`${fnName}\` destructures internal DI/override fields from a public RSC Flight RPC parameter. Move DI into \`service.ts\` without \`"use server"\`.`,
          });
          return;
        }

        if (maskedType && UNSAFE_SERVER_ACTION_TYPE_RE.test(maskedType)) {
          violations.push({
            ruleId: "PM-013",
            file: rel,
            line,
            message: `Exported Server Action \`${fnName}\` accepts a non-serializable callback, runtime client, or DI options type (\`${parsed.paramName || "param"}\`). Keep Server Action parameters strictly JSON/FormData-serializable.`,
          });
          return;
        }
      }
    };

    let m: RegExpExecArray | null;
    exportFnRe.lastIndex = 0;
    while ((m = exportFnRe.exec(masked)) !== null) {
      const openIdx = m.index + m[0].length - 1;
      inspectExportedSignature(m[1] || "default", m.index, openIdx, false);
    }

    exportConstFnExprRe.lastIndex = 0;
    while ((m = exportConstFnExprRe.exec(masked)) !== null) {
      const openIdx = m.index + m[0].length - 1;
      inspectExportedSignature(m[1] || "anonymous", m.index, openIdx, false);
    }

    exportConstArrowRe.lastIndex = 0;
    while ((m = exportConstArrowRe.exec(masked)) !== null) {
      const openIdx = m.index + m[0].length - 1;
      inspectExportedSignature(m[1] || "anonymous", m.index, openIdx, true);
    }
  }

  return violations;
}

export function runAllArchitectureGuards(repoRoot: string): GuardViolation[] {
  return [
    ...checkPm001RootLayoutCanonical(repoRoot),
    ...checkPm005PublicDocsHygiene(repoRoot),
    ...checkPm007GeminiTimeout(repoRoot),
    ...checkPm008SqlUnaccentSchema(repoRoot),
    ...checkPm010SupabaseSecretBearer(repoRoot),
    ...checkPm011PostgresSupavisorPooling(repoRoot),
    ...checkPm013ServerActionBoundary(repoRoot),
  ];
}

function formatViolations(violations: GuardViolation[]): string {
  return violations.map((v) => `[${v.ruleId}] ${v.file}:${v.line} — ${v.message}`).join("\n");
}

const REPO_ROOT = process.env.GUARD_REPO_ROOT
  ? path.resolve(process.env.GUARD_REPO_ROOT)
  : process.cwd();

describe("Architecture Guardrails", () => {
  it("PM-001: root layout.tsx does not declare alternates.canonical or openGraph.url", () => {
    const violations = checkPm001RootLayoutCanonical(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-005: public docs and guardrail header do not leak internal workflow files, legacy handles, or local paths", () => {
    const violations = checkPm005PublicDocsHygiene(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-007: @google/genai factories and runtime calls configure bounded timeout (<= 10000ms) and retry policy", () => {
    const violations = checkPm007GeminiTimeout(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-008: SQL migrations and RLS scripts do not hardcode public extension schema", () => {
    const violations = checkPm008SqlUnaccentSchema(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-010: source code does not pair Authorization: Bearer with sb_secret_ without a local JWT guard", () => {
    const violations = checkPm010SupabaseSecretBearer(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-011: postgres.js clients disable prepared statements and avoid Supavisor :6543 pipelining", () => {
    const violations = checkPm011PostgresSupavisorPooling(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it('PM-013: exported "use server" Server Actions do not expose DI/options or non-serializable parameters', () => {
    const violations = checkPm013ServerActionBoundary(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });
});

function withTempRepo(files: Record<string, string>, fn: (tmpRoot: string) => void): void {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "studio-guard-"));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const absPath = path.join(tmpRoot, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, "utf8");
    }
    fn(tmpRoot);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

describe("Architecture Guardrails — Synthetic Fixture Tests", () => {
  it("collectSourceFiles scans multi-root and edge-function directories even when src/ exists", () => {
    withTempRepo(
      {
        "src/index.ts": "export const a = 1;",
        "app/route.ts": "export const b = 2;",
        "packages/core/client.ts": "export const c = 3;",
        "supabase/functions/webhook/index.ts": "export const d = 4;",
      },
      (tmpRoot) => {
        const rels = collectSourceFiles(tmpRoot).map((f) => toPosixRelative(tmpRoot, f));
        expect(rels).toContain("src/index.ts");
        expect(rels).toContain("app/route.ts");
        expect(rels).toContain("packages/core/client.ts");
        expect(rels).toContain("supabase/functions/webhook/index.ts");
      }
    );
  });

  it("PM-001 rejects openGraph.url and alternates.canonical while allowing nested openGraph.images[].url", () => {
    withTempRepo(
      {
        "src/app/layout.tsx": `
export const metadata = {
  metadataBase: new URL("https://example.com"),
  alternates: { canonical: "/" },
  openGraph: {
    title: "App",
    url: "/",
    images: [{ url: "/opengraph-image" }],
  },
};
metadata.openGraph.url = "/bad";
`,
      },
      (tmpRoot) => {
        const violations = checkPm001RootLayoutCanonical(tmpRoot);
        expect(violations.length).toBe(3);
        expect(violations.every((v) => v.ruleId === "PM-001")).toBe(true);
      }
    );

    withTempRepo(
      {
        "src/app/layout.tsx": `
export const metadata = {
  metadataBase: new URL("https://example.com"),
  openGraph: {
    title: "App",
    images: [{ url: "/opengraph-image" }],
  },
};
`,
      },
      (tmpRoot) => {
        expect(checkPm001RootLayoutCanonical(tmpRoot)).toEqual([]);
      }
    );
  });

  it("PM-005 catches bare workflow names, legacy handle, and Windows path leaks across docs and guard header", () => {
    const leakedWorkflow = `${"LEAD_"}${"PLAYBOOK"}`;
    const leakedHandle = `${"giakiet"}${"22102006"}`;
    const leakedPath = `F:\\${"Desktop"}\\Documents\\${"_HQ"}\\notes.md`;

    withTempRepo(
      {
        "docs/v2/ARCHITECTURE.md": `See ${leakedWorkflow} for notes.`,
        "SECURITY.md": `Contact @${leakedHandle}.`,
        "docs/LEAD_STATUS.md": `Local-only ${leakedWorkflow} should be skipped.`,
        "tests/unit/architecture.guard.test.ts": `/**\n * Source: ${leakedPath}\n */\nexport const ok = true;`,
      },
      (tmpRoot) => {
        const violations = checkPm005PublicDocsHygiene(tmpRoot);
        const files = violations.map((v) => v.file);
        expect(files).toContain("docs/v2/ARCHITECTURE.md");
        expect(files).toContain("SECURITY.md");
        expect(files).toContain("tests/unit/architecture.guard.test.ts");
        expect(files).not.toContain("docs/LEAD_STATUS.md");
      }
    );

    withTempRepo(
      {
        "README.md": "# Clean Public README\nBuilt by @giakietdev.",
        "SECURITY.md": "# Security Policy",
        "docs/v2/ARCHITECTURE.md": "# Clean Architecture",
      },
      (tmpRoot) => {
        expect(checkPm005PublicDocsHygiene(tmpRoot)).toEqual([]);
      }
    );
  });

  it("PM-007 enforces timeout <= 10000ms, constructor retryOptions, interactions.create maxRetries: 0, and timer-backed Promise.race", () => {
    withTempRepo(
      {
        "src/lib/bad-retry.ts": `
import { GoogleGenAI } from "@google/genai";
export function makeClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 10_000 } });
}
`,
        "src/lib/bad-excessive-timeout.ts": `
import { GoogleGenAI } from "@google/genai";
export function makeClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 60000, retryOptions: { attempts: 1 } } });
}
`,
        "src/lib/bad-race.ts": `
import { GoogleGenAI } from "@google/genai";
export async function run(ai: GoogleGenAI, fallback: Promise<unknown>) {
  return Promise.race([ai.models.generateContent({ model: "m", contents: "hi" }), fallback]);
}
`,
        "src/lib/bad-ctor-with-call.ts": `
import { GoogleGenAI } from "@google/genai";
export async function run(apiKey: string) {
  const ai = new GoogleGenAI({ apiKey });
  return ai.interactions.create({ model: "m", input: "hi" }, { timeout_ms: 8000, maxRetries: 0 });
}
`,
        "src/lib/bad-interactions-retry.ts": `
import { GoogleGenAI } from "@google/genai";
export async function run(apiKey: string) {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 10_000, retryOptions: { attempts: 1 } },
  });
  return ai.interactions.create({ model: "m", input: "maxRetries: 0" }, { timeout_ms: 8000 });
}
`,
      },
      (tmpRoot) => {
        const violations = checkPm007GeminiTimeout(tmpRoot);
        const files = violations.map((v) => v.file);
        expect(files).toContain("src/lib/bad-retry.ts");
        expect(files).toContain("src/lib/bad-excessive-timeout.ts");
        expect(files).toContain("src/lib/bad-race.ts");
        expect(files).toContain("src/lib/bad-ctor-with-call.ts");
        expect(files).toContain("src/lib/bad-interactions-retry.ts");
      }
    );

    withTempRepo(
      {
        "src/lib/good-gemini.ts": `
import { GoogleGenAI } from "@google/genai";
export function makeClient(apiKey: string) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 10_000, retryOptions: { attempts: 1 } },
  });
}
`,
        "src/lib/good-race.ts": `
import { GoogleGenAI } from "@google/genai";
export async function run(ai: GoogleGenAI) {
  const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000));
  return Promise.race([ai.models.generateContent({ model: "m", contents: "hi" }), timeoutPromise]);
}
`,
        "src/lib/good-interactions.ts": `
import { GoogleGenAI } from "@google/genai";
export async function run(apiKey: string, getGeminiRequestOptions: (ms: number) => Record<string, unknown>) {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 10_000, retryOptions: { attempts: 1 } },
  });
  await ai.interactions.create({ model: "m", input: "a" }, { timeout_ms: 8000, maxRetries: 0 });
  await ai.interactions.create({ model: "m", input: "b" }, { timeout_ms: 8000, retries: { strategy: "none" } });
  return ai.interactions.create({ model: "m", input: "c" }, getGeminiRequestOptions(8000));
}
`,
      },
      (tmpRoot) => {
        expect(checkPm007GeminiTimeout(tmpRoot)).toEqual([]);
      }
    );
  });

  it("PM-008 catches public.similarity, public.gin_trgm_ops, and docs/v2/supabase-realtime-rls.sql", () => {
    withTempRepo(
      {
        "drizzle/0009_bad.sql": `
CREATE INDEX idx_bad ON jobs USING gin (title public.gin_trgm_ops);
SELECT public.similarity('a', 'b');
`,
        "docs/v2/supabase-realtime-rls.sql": `
SELECT public.unaccent('hello');
`,
      },
      (tmpRoot) => {
        const violations = checkPm008SqlUnaccentSchema(tmpRoot);
        expect(violations.length).toBe(3);
        expect(violations.map((v) => v.file)).toContain("docs/v2/supabase-realtime-rls.sql");
      }
    );

    withTempRepo(
      {
        "drizzle/0009_good.sql": `
-- dynamic schema resolution
SELECT extensions.unaccent('hello');
`,
        "docs/v2/supabase-realtime-rls.sql": `
SELECT true;
`,
      },
      (tmpRoot) => {
        expect(checkPm008SqlUnaccentSchema(tmpRoot)).toEqual([]);
      }
    );
  });

  it("PM-010 enforces local JWT guard per Bearer match (no file-wide bypass)", () => {
    withTempRepo(
      {
        "src/lib/bad-split.ts": `
const host = "a.b.c".split(".")[0];
const key = process.env.SUPABASE_SECRET_KEY ?? "";
export const headers = {
  "x-host": host,
  Authorization: \`Bearer \${key}\`,
};
`,
        "src/lib/bad-mixed-handlers.ts": `
export function safeHandler(token: string) {
  if (token.startsWith("eyJ")) {
    return { Authorization: \`Bearer \${token}\` };
  }
  return { apikey: token };
}

export function unsafeHandler() {
  const secret = process.env.SUPABASE_SECRET_KEY ?? "";
  return { Authorization: \`Bearer \${secret}\` };
}
`,
      },
      (tmpRoot) => {
        const violations = checkPm010SupabaseSecretBearer(tmpRoot);
        const files = violations.map((v) => v.file);
        expect(files).toContain("src/lib/bad-split.ts");
        expect(files).toContain("src/lib/bad-mixed-handlers.ts");
      }
    );

    withTempRepo(
      {
        "src/lib/good-supabase.ts": `
const key = process.env.SUPABASE_SECRET_KEY ?? "";
export const headers: Record<string, string> = { apikey: key };
if (!key.startsWith("sb_secret_")) {
  headers.Authorization = \`Bearer \${key}\`;
}
`,
      },
      (tmpRoot) => {
        expect(checkPm010SupabaseSecretBearer(tmpRoot)).toEqual([]);
      }
    );
  });

  it("PM-011 flags risky postgres.js pooling while allowing pg/node-postgres and non-Supavisor prepare: false", () => {
    withTempRepo(
      {
        "src/db/bad-no-prepare.ts": `
import postgres from "postgres";
export const sql = postgres(process.env.DATABASE_URL ?? "");
`,
        "src/db/bad-supavisor.ts": `
import postgres from "postgres";
export const sql = postgres("postgres://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres", {
  prepare: false,
});
`,
      },
      (tmpRoot) => {
        const violations = checkPm011PostgresSupavisorPooling(tmpRoot);
        const files = violations.map((v) => v.file);
        expect(files).toContain("src/db/bad-no-prepare.ts");
        expect(files).toContain("src/db/bad-supavisor.ts");
      }
    );

    withTempRepo(
      {
        "src/db/good-pg.ts": `
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, query_timeout: 15000 });
export const db = drizzle(pool);
`,
        "src/db/good-direct-postgresjs.ts": `
import postgres from "postgres";
export const sql = postgres(process.env.DIRECT_DB_URL ?? "", { prepare: false, max: 1 });
`,
      },
      (tmpRoot) => {
        expect(checkPm011PostgresSupavisorPooling(tmpRoot)).toEqual([]);
      }
    );
  });

  it('PM-013 blocks DI/options and non-serializable params in "use server" while allowing legitimate actions', () => {
    withTempRepo(
      {
        "src/features/reviews/bad-actions.ts": `
"use server";
export async function submitReviewAction(input: { rating: number }, options?: { now?: () => Date }) {
  return { ok: true, input, options };
}
export async function syncWithClock(input: string, getNow: () => Date) {
  return { input, t: getNow() };
}
export async function tooManyArgs(a: string, b: string, c: string, d: string) {
  return { a, b, c, d };
}
`,
      },
      (tmpRoot) => {
        const violations = checkPm013ServerActionBoundary(tmpRoot);
        expect(violations.length).toBe(3);
        expect(violations.every((v) => v.ruleId === "PM-013")).toBe(true);
      }
    );

    withTempRepo(
      {
        "src/features/reviews/good-actions.ts": `
"use server";
export async function submitReviewAction(input: { rating: number }) {
  return { ok: true, input };
}
export async function submitFormAction(prevState: { error?: string }, formData: FormData) {
  return { prevState, name: formData.get("name") };
}
export async function listApplicantsAction(orgSlug: string, jobId: string, filters?: { q?: string }) {
  return { orgSlug, jobId, filters };
}
`,
        "src/features/reviews/service.ts": `
export async function submitReviewService(input: { rating: number }, options?: { now?: () => Date }) {
  return { ok: true, input, options };
}
`,
      },
      (tmpRoot) => {
        expect(checkPm013ServerActionBoundary(tmpRoot)).toEqual([]);
      }
    );
  });
});
