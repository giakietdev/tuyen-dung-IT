/**
 * VN.ITJobs v2 — Static Architecture Guardrails (`architecture.guard.test.ts`)
 *
 * Deterministic, zero-network static checks that run in milliseconds under CI
 * to prevent recurring SEO, security, serverless timeout, and database regressions:
 *
 * - PM-001: Root `src/app/layout.tsx` must not declare `alternates.canonical` or `openGraph.url`.
 * - PM-005: Public docs (`AGENTS.md`, `README.md`, `SECURITY.md`, and `docs/` Markdown files)
 *           plus this file's header comment must not leak local-only workflow files, legacy handles,
 *           or workstation file paths.
 * - PM-007: `@google/genai` factories and runtime calls must configure both a bounded timeout
 *           and bounded retry policy (`retryOptions: { attempts: 1 }` / `maxRetries: 0`).
 * - PM-008: SQL migrations and RLS scripts must not hardcode `public.unaccent(`,
 *           `public.similarity(`, or `public.gin_trgm_ops`.
 * - PM-010: Source code must not pair `Authorization: Bearer` with Supabase `sb_secret_`
 *           opaque keys without an explicit JWT format guard.
 *
 * Optional override for scanning another repository path:
 *   Set `GUARD_REPO_ROOT="/path/to/repo"`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

export interface GuardViolation {
  ruleId: "PM-001" | "PM-005" | "PM-007" | "PM-008" | "PM-010";
  file: string;
  line: number;
  message: string;
}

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

function collectSourceFiles(repoRoot: string): string[] {
  const srcDir = path.join(repoRoot, "src");
  if (fs.existsSync(srcDir)) {
    return walkFiles(srcDir, isProductionSourceFile);
  }
  const results: string[] = [];
  for (const fallback of ["app", "lib", "pages", "server"]) {
    walkFiles(path.join(repoRoot, fallback), isProductionSourceFile, results);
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
    if (ch === "/" && next !== "/" && next !== "*" && (!prevNonWs || "=(,:![!&|?{};\n".includes(prevNonWs))) {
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

  // Also scan the leading header comment of `tests/unit/architecture.guard.test.ts`
  const guardFile = path.join(repoRoot, "tests", "unit", "architecture.guard.test.ts");
  if (fs.existsSync(guardFile)) {
    const header = extractLeadingHeaderComment(fs.readFileSync(guardFile, "utf8"));
    if (header) {
      scanText(guardFile, header);
    }
  }

  return violations;
}

/**
 * PM-007: Every `@google/genai` runtime API call must configure a bounded timeout
 * (`httpOptions.timeout`, `timeout`, `timeout_ms`, `timeoutMs`, `withTimeout`/`raceWithTimeout`)
 * or `AbortSignal` / `AbortController` — verified per call site (immune to prompt-string spoofing).
 */
export function checkPm007GeminiTimeout(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const callTimeoutConfigRe =
    /\bAbortSignal\b|\bAbortController\b|\bgetGeminiRequestOptions\s*\(|\btimeout(?:_ms|Ms)?\s*(?::|,|\})|\b(?:abortSignal|signal)\s*(?::|,|\})/;
  const wrapperRe = /\b(?:(?:with|raceWith|runWith|executeWith)Timeout|Promise\s*\.\s*race)\s*\(/g;
  const ctorRe = /\bnew\s+GoogleGenAI\s*\(/g;
  const specificApiCallRe =
    /\.\s*interactions\s*\.\s*create\s*\(|\.\s*models\s*\.\s*(?:generateContent|generateContentStream|embedContent|generateImages|generateVideos)\s*\(/g;
  const chatsCallRe = /\.\s*chats\s*\.\s*create\s*\(/g;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);

    const mentionsGenAi = /["']@google\/genai["']/.test(code) || /\bGoogleGenAI\b/.test(masked);

    // 1. Collect timeout wrapper spans (`raceWithTimeout(...)`, `withTimeout(...)`, `Promise.race(...)`)
    const wrapperSpans: Array<{ start: number; end: number }> = [];
    wrapperRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = wrapperRe.exec(masked)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
      wrapperSpans.push({ start: openIdx, end: closeIdx });
    }

    // 2. Inspect `new GoogleGenAI(...)` constructors for BOTH bounded timeout AND `retryOptions: { attempts: 1 }`
    const retryOptionsRe = /\bretryOptions\s*:\s*\{[^}]*\battempts\s*:\s*1\b/;
    const ctors: Array<{ index: number; hasTimeout: boolean; hasBoundedRetry: boolean }> = [];
    ctorRe.lastIndex = 0;
    while ((match = ctorRe.exec(masked)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findMatchingDelimiter(masked, openIdx, "(", ")");
      const ctorArgs = masked.slice(openIdx, closeIdx + 1);
      ctors.push({
        index: match.index,
        hasTimeout: callTimeoutConfigRe.test(ctorArgs),
        hasBoundedRetry: retryOptionsRe.test(ctorArgs),
      });
    }
    const allClientsHaveDefaultTimeoutAndRetry =
      ctors.length > 0 && ctors.every((c) => c.hasTimeout && c.hasBoundedRetry);

    // 3. Collect all runtime API invocations in the file
    const apiCalls: Array<{ index: number; openIdx: number }> = [];
    specificApiCallRe.lastIndex = 0;
    while ((match = specificApiCallRe.exec(masked)) !== null) {
      apiCalls.push({
        index: match.index,
        openIdx: match.index + match[0].length - 1,
      });
    }
    if (mentionsGenAi) {
      chatsCallRe.lastIndex = 0;
      while ((match = chatsCallRe.exec(masked)) !== null) {
        apiCalls.push({
          index: match.index,
          openIdx: match.index + match[0].length - 1,
        });
      }
    }

    // 4. Verify each API call site individually
    if (apiCalls.length > 0) {
      for (const call of apiCalls) {
        if (allClientsHaveDefaultTimeoutAndRetry) continue;
        const closeIdx = findMatchingDelimiter(masked, call.openIdx, "(", ")");
        const argsSlice = masked.slice(call.openIdx, closeIdx + 1);
        const insideTimeoutWrapper = wrapperSpans.some(
          (span) => span.start <= call.index && call.index <= span.end
        );
        if (!callTimeoutConfigRe.test(argsSlice) && !insideTimeoutWrapper) {
          violations.push({
            ruleId: "PM-007",
            file: rel,
            line: lineNumberAt(code, call.index),
            message:
              "`@google/genai` runtime call is missing a bounded timeout (`httpOptions.timeout` / `timeout` / `timeout_ms` / `withTimeout`) or `AbortSignal` / `AbortController`. Also configure `retryOptions: { attempts: 1 }` on serverless paths.",
          });
        }
      }
    } else if (ctors.length > 0) {
      // Standalone client factory with no local calls: require BOTH default timeout AND bounded retryOptions
      for (const ctor of ctors) {
        if (!ctor.hasTimeout || !ctor.hasBoundedRetry) {
          violations.push({
            ruleId: "PM-007",
            file: rel,
            line: lineNumberAt(code, ctor.index),
            message:
              "`new GoogleGenAI(...)` client factory must configure BOTH a bounded timeout (`httpOptions: { timeout }`) AND `retryOptions: { attempts: 1 }` to prevent serverless retry storms.",
          });
        }
      }
    }
  }

  return violations;
}

/**
 * PM-008: SQL migration files must not hardcode `public.unaccent(` (Supabase installs
 * extensions into the `extensions` schema, causing SQLSTATE 42883).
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

/**
 * PM-010: Source code must not pair `Authorization: Bearer` with Supabase `sb_secret_`
 * opaque keys (Supabase 2026 rejects non-JWT `sb_secret_` Bearer tokens with `ERR_JWS_INVALID`).
 */
export function checkPm010SupabaseSecretBearer(repoRoot: string): GuardViolation[] {
  const files = collectSourceFiles(repoRoot);
  const violations: GuardViolation[] = [];

  const directSecretBearerRes = [
    /\bBearer\s+[^\r\n"'`]*sb_secret_/gi,
    /\bBearer\s+\$\{[^}\r\n]*(?:sb_secret|sbSecret)[^}\r\n]*\}/gi,
    /["'`]Bearer\s+["'`]\s*\+\s*[^;\r\n]*(?:sb_secret|sbSecret)/gi,
  ];

  // Explicit JWT guard or negated `sb_secret_` check (never treat generic `.split(".")` as a JWT guard)
  const validJwtGuardRe =
    /\bisCompactJwtKey\b|\.startsWith\(\s*["']eyJ["']\s*\)|!\s*[\w$.()]+\s*\.startsWith\(\s*["']sb_secret_["']\s*\)/;

  const invertedGuardRe = /\bif\s*\(\s*[^!()]*\.startsWith\(\s*["']sb_secret_["']\s*\)\s*\)\s*\{/g;
  const authBearerMultilineRe =
    /\bAuthorization\b[\s\S]{0,160}?\bBearer\b|\bheaders\.set\(\s*["']Authorization["']\s*,[\s\S]{0,120}?\bBearer\b/i;

  for (const absPath of files) {
    const raw = fs.readFileSync(absPath, "utf8");
    const code = stripJsComments(raw);
    const masked = maskJsStringsAndComments(raw);
    const rel = toPosixRelative(repoRoot, absPath);
    const reportedLines = new Set<number>();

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

    const hasValidGuard = validJwtGuardRe.test(code);
    if (hasValidGuard) continue;

    // 3. Unguarded direct `SUPABASE_SECRET_KEY` in `Bearer` (template literal or string concatenation)
    const directEnvBearerRes = [
      /\bBearer\s+\$\{[^}\r\n]*SUPABASE_SECRET_KEY[^}\r\n]*\}/gi,
      /["'`]Bearer\s+["'`]\s*\+\s*[^;\r\n]*\bSUPABASE_SECRET_KEY\b/gi,
    ];
    for (const re of directEnvBearerRes) {
      re.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(code)) !== null) {
        report(
          match.index,
          "Do not pass `SUPABASE_SECRET_KEY` directly into `Authorization: Bearer` without checking for legacy 3-segment JWT format."
        );
      }
    }

    // 4. Local variables bound to `sb_secret_` or `SUPABASE_SECRET_KEY` passed into `Bearer`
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
      const varBearerRes = [
        new RegExp(`\\bBearer\\s+\\$\\{[^}\\r\\n]*\\b${esc}\\b[^}\\r\\n]*\\}`, "g"),
        new RegExp(`["'\`]Bearer\\s+["'\`]\\s*\\+\\s*[^;\\r\\n]*\\b${esc}\\b`, "g"),
      ];
      for (const re of varBearerRes) {
        let match: RegExpExecArray | null;
        while ((match = re.exec(code)) !== null) {
          report(
            match.index,
            `Variable \`${varName}\` holds a Supabase secret key and is sent in unguarded \`Authorization: Bearer\`. Use \`apikey\` for \`sb_secret_\` keys and gate \`Authorization: Bearer\` behind a 3-segment JWT check.`
          );
        }
      }
    }

    // 5. Fallback: literal `sb_secret_` paired with multiline `Authorization` + `Bearer` in same file
    if (reportedLines.size === 0 && /\bsb_secret_/i.test(code)) {
      const authBearerMatch = authBearerMultilineRe.exec(code);
      if (authBearerMatch) {
        report(
          authBearerMatch.index,
          "File pairs `sb_secret_` with an unguarded `Authorization: Bearer` header. Use `apikey` for `sb_secret_` keys and gate `Authorization: Bearer` behind a 3-segment JWT check."
        );
      }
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

  it("PM-007: @google/genai factories and runtime calls configure bounded timeout and retry policy", () => {
    const violations = checkPm007GeminiTimeout(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-008: SQL migrations and RLS scripts do not hardcode public extension schema", () => {
    const violations = checkPm008SqlUnaccentSchema(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it("PM-010: source code does not pair Authorization: Bearer with sb_secret_", () => {
    const violations = checkPm010SupabaseSecretBearer(REPO_ROOT);
    expect(violations, formatViolations(violations)).toEqual([]);
  });
});

function withTempRepo(files: Record<string, string>, fn: (tmpRoot: string) => void): void {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vnitjobs-guard-"));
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
  it("PM-001 rejects openGraph.url and alternates.canonical while allowing nested openGraph.images[].url", () => {
    withTempRepo(
      {
        "src/app/layout.tsx": `
export const metadata = {
  metadataBase: new URL("https://vnitjobs.me"),
  alternates: { canonical: "/" },
  openGraph: {
    title: "VN.ITJobs",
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
  metadataBase: new URL("https://vnitjobs.me"),
  openGraph: {
    title: "VN.ITJobs",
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

  it("PM-007 requires both timeout and retryOptions attempts: 1 on GoogleGenAI factory", () => {
    withTempRepo(
      {
        "src/lib/bad-gemini.ts": `
import { GoogleGenAI } from "@google/genai";
export function makeClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 10_000 } });
}
`,
      },
      (tmpRoot) => {
        const violations = checkPm007GeminiTimeout(tmpRoot);
        expect(violations.length).toBe(1);
        expect(violations[0]?.ruleId).toBe("PM-007");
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

  it("PM-010 does not skip file on unrelated .split('.') and enforces explicit JWT guard", () => {
    withTempRepo(
      {
        "src/lib/bad-supabase.ts": `
const host = "a.b.c".split(".")[0];
const key = process.env.SUPABASE_SECRET_KEY ?? "";
export const headers = {
  "x-host": host,
  Authorization: \`Bearer \${key}\`,
};
`,
      },
      (tmpRoot) => {
        const violations = checkPm010SupabaseSecretBearer(tmpRoot);
        expect(violations.length).toBe(1);
        expect(violations[0]?.ruleId).toBe("PM-010");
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
});
