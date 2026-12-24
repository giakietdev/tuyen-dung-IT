import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import enMessages from "@/messages/en.json";
import viMessages from "@/messages/vi.json";

const REPO_ROOT = process.cwd();
const SRC_ROOT = path.resolve(REPO_ROOT, "src");

function flattenLeafMessages(
  node: unknown,
  prefix = "",
  out: Map<string, unknown> = new Map()
): Map<string, unknown> {
  if (typeof node !== "object" || node === null || Array.isArray(node)) {
    out.set(prefix, node);
    return out;
  }

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      flattenLeafMessages(value, fullKey, out);
    } else {
      out.set(fullKey, value);
    }
  }

  return out;
}

function walkSourceFiles(dir: string, extensions: ReadonlySet<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) {
    return out;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(fullPath, extensions, out);
    } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
      out.push(fullPath);
    }
  }

  return out;
}

function extractPlaceholders(template: string): string[] {
  const matches: string[] = [];
  for (const match of template.matchAll(/\{(\w+)\}/g)) {
    const token = match[1];
    if (token) {
      matches.push(token);
    }
  }
  return matches.sort();
}

const VIETNAMESE_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

/**
 * Only files whose static server-rendered asset is intentionally Vietnamese-first
 * (social preview card image) may be listed here. Never add interactive UI `.tsx` files.
 */
const TSX_VIETNAMESE_ALLOWLIST: ReadonlySet<string> = new Set([
  "src/app/opengraph-image.tsx",
]);

function collectTsxCommentRanges(
  source: string,
  sourceFile: ts.SourceFile,
  node: ts.Node,
  out: ts.CommentRange[]
): void {
  const leading = ts.getLeadingCommentRanges(source, node.pos);
  if (leading) {
    out.push(...leading);
  }
  const trailing = ts.getTrailingCommentRanges(source, node.end);
  if (trailing) {
    out.push(...trailing);
  }
  for (const child of node.getChildren(sourceFile)) {
    collectTsxCommentRanges(source, sourceFile, child, out);
  }
}

/**
 * Strips all JS/TS/JSX comments (`// ...`, `/* ... *\/`, `{/* ... *\/}`) using the TypeScript
 * TSX AST so string literals (e.g. `https://...`, `accept="image/*"`) and JSX text with
 * apostrophes remain intact while preserving original line numbers.
 */
function stripTsxComments(source: string, fileName: string): string {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const ranges: ts.CommentRange[] = [];
  collectTsxCommentRanges(source, sourceFile, sourceFile, ranges);

  if (ranges.length === 0) {
    return source;
  }

  const chars = source.split("");
  for (const range of ranges) {
    for (let i = range.pos; i < range.end; i += 1) {
      if (chars[i] !== "\n") {
        chars[i] = " ";
      }
    }
  }
  return chars.join("");
}

describe("VN.ITJobs v2.13 — i18n Dictionary Parity & Anti-Regression Guards", () => {
  const viFlat = flattenLeafMessages(viMessages);
  const enFlat = flattenLeafMessages(enMessages);

  it("enforces 100% bidirectional leaf key parity with zero missing, extra, or empty values", () => {
    expect(viFlat.size).toBeGreaterThan(2000);
    expect(enFlat.size).toBe(viFlat.size);

    const missingInEn: string[] = [];
    const extraInEn: string[] = [];
    const emptyInVi: string[] = [];
    const emptyInEn: string[] = [];

    for (const [key, value] of viFlat.entries()) {
      if (!enFlat.has(key)) {
        missingInEn.push(key);
      }
      if (typeof value !== "string" || value.trim().length === 0) {
        emptyInVi.push(key);
      }
    }

    for (const [key, value] of enFlat.entries()) {
      if (!viFlat.has(key)) {
        extraInEn.push(key);
      }
      if (typeof value !== "string" || value.trim().length === 0) {
        emptyInEn.push(key);
      }
    }

    expect(missingInEn).toEqual([]);
    expect(extraInEn).toEqual([]);
    expect(emptyInVi).toEqual([]);
    expect(emptyInEn).toEqual([]);
  });

  it("enforces 100% {placeholder} variable-name parity per leaf key between vi.json and en.json", () => {
    const mismatches: Array<{ key: string; vi: string[]; en: string[] }> = [];

    for (const [key, viValue] of viFlat.entries()) {
      const enValue = enFlat.get(key);
      if (typeof viValue !== "string" || typeof enValue !== "string") {
        continue;
      }
      const viVars = extractPlaceholders(viValue);
      const enVars = extractPlaceholders(enValue);
      if (viVars.join(",") !== enVars.join(",")) {
        mismatches.push({ key, vi: viVars, en: enVars });
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("contains zero stray Vietnamese diacritics anywhere in src/messages/en.json", () => {
    const violations: Array<{ key: string; value: string }> = [];

    for (const [key, value] of enFlat.entries()) {
      if (typeof value !== "string") {
        continue;
      }
      // Currency symbol `₫` is outside the Vietnamese diacritic letter range and explicitly allowed.
      if (VIETNAMESE_DIACRITIC_RE.test(value)) {
        violations.push({ key, value });
      }
    }

    expect(violations).toEqual([]);
  });

  it("forbids importing the static `t` function directly from `@/lib/i18n` in any `src/**/*.tsx` file", () => {
    const tsxFiles = walkSourceFiles(SRC_ROOT, new Set([".tsx"]));
    expect(tsxFiles.length).toBeGreaterThan(50);

    const importI18nRe = /import\s*\{([^}]+)\}\s*from\s*["']@\/lib\/i18n["']/g;
    const violations: Array<{ file: string; importStatement: string }> = [];

    for (const absPath of tsxFiles) {
      const content = fs.readFileSync(absPath, "utf8");
      for (const match of content.matchAll(importI18nRe)) {
        const clause = match[1];
        if (!clause) {
          continue;
        }
        const specifiers = clause
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        const importsStaticT = specifiers.some((spec) => /^t(?:\s+as\s+\w+)?$/.test(spec));
        if (importsStaticT) {
          violations.push({
            file: path.relative(REPO_ROOT, absPath).replace(/\\/g, "/"),
            importStatement: match[0],
          });
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("verifies every static literal `t(\"...\")` dot-key across `src/**/*.{ts,tsx}` exists in both vi.json and en.json", () => {
    const sourceFiles = walkSourceFiles(SRC_ROOT, new Set([".ts", ".tsx"]));
    expect(sourceFiles.length).toBeGreaterThan(100);

    const literalTCallRe = /(?<![\w.$])t\(\s*["']([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)["']/g;
    const danglingKeys: Array<{ file: string; key: string }> = [];
    let totalStaticCalls = 0;

    for (const absPath of sourceFiles) {
      const content = fs.readFileSync(absPath, "utf8");
      for (const match of content.matchAll(literalTCallRe)) {
        const key = match[1];
        if (!key) {
          continue;
        }
        totalStaticCalls += 1;
        if (!viFlat.has(key) || !enFlat.has(key)) {
          danglingKeys.push({
            file: path.relative(REPO_ROOT, absPath).replace(/\\/g, "/"),
            key,
          });
        }
      }
    }

    expect(totalStaticCalls).toBeGreaterThan(500);
    expect(danglingKeys).toEqual([]);
  });

  it("forbids hardcoded Vietnamese diacritics in non-comment code across every `src/**/*.tsx` file (except explicit allowlist)", () => {
    const tsxFiles = walkSourceFiles(SRC_ROOT, new Set([".tsx"]));
    expect(tsxFiles.length).toBeGreaterThan(150);

    const violations: Array<{ file: string; line: number; snippet: string }> = [];
    let scannedCount = 0;

    for (const absPath of tsxFiles) {
      const relPath = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
      if (TSX_VIETNAMESE_ALLOWLIST.has(relPath)) {
        continue;
      }

      scannedCount += 1;
      const rawSource = fs.readFileSync(absPath, "utf8");
      const stripped = stripTsxComments(rawSource, relPath);
      const lines = stripped.split(/\r?\n/);

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? "";
        if (VIETNAMESE_DIACRITIC_RE.test(line)) {
          violations.push({
            file: relPath,
            line: i + 1,
            snippet: line.trim().slice(0, 140),
          });
        }
      }
    }

    expect(scannedCount).toBe(tsxFiles.length - TSX_VIETNAMESE_ALLOWLIST.size);
    expect(violations).toEqual([]);
  });
});
