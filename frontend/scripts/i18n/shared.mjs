// Shared helpers for the i18n codemod, extractor and checker.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SRC = path.join(FRONTEND_ROOT, "src");
export const I18N_DIR = path.join(SRC, "i18n");
export const EN_FILE = path.join(I18N_DIR, "en.json");
export const BACKEND_SRC = path.resolve(FRONTEND_ROOT, "../backend/src");

export function listSourceFiles(root, { includeTs = true } = {}) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (["node_modules", "dist", "i18n", "__tests__", "test", "generated"].includes(entry.name)) continue;
        walk(full);
      } else if (/\.tsx$/.test(entry.name) || (includeTs && /\.ts$/.test(entry.name))) {
        if (/\.(test|spec|e2e)\.tsx?$/.test(entry.name) || entry.name.endsWith(".d.ts")) continue;
        out.push(full);
      }
    }
  };
  walk(root);
  return out.sort();
}

export function parse(file, text = fs.readFileSync(file, "utf8")) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

/** Attributes whose value is read by a person. */
export const TEXT_ATTRIBUTES = new Set([
  "placeholder", "title", "aria-label", "aria-description", "aria-valuetext", "alt", "label", "description", "subtitle",
  "heading", "hint", "helperText", "helpText", "emptyText", "emptyLabel", "emptyMessage", "emptyTitle", "emptyDescription",
  "message", "text", "tooltip", "confirmLabel", "cancelLabel", "submitLabel", "actionLabel", "caption", "legend",
  "loadingText", "loadingLabel", "eyebrow", "kicker", "subTitle", "pageTitle", "headline", "lead", "note", "unit",
  "badge", "statusLabel", "detail", "details", "info", "warning", "error", "success", "prefix", "suffix",
  "buttonLabel", "buttonText", "linkLabel", "linkText", "searchPlaceholder", "noResultsText", "confirmText",
  "cancelText", "okText", "primaryLabel", "secondaryLabel", "sectionTitle", "cardTitle", "headerTitle", "summary",
  "explanation", "reason", "question", "answer", "sub", "meta", "trend", "trendLabel", "valueLabel", "metricLabel",
]);

const HTML_ENTITIES = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", middot: "·", rarr: "→", larr: "←", hellip: "…",
  mdash: "—", ndash: "–", laquo: "«", raquo: "»", times: "×", copy: "©", bull: "•", deg: "°", euro: "€", rsquo: "’",
  lsquo: "‘", ldquo: "“", rdquo: "”", thinsp: " ", ensp: " ", emsp: " ", plusmn: "±", le: "≤", ge: "≥",
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === "#") return String.fromCodePoint(name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    return HTML_ENTITIES[name] ?? whole;
  });
}

/** React's rule for JSX text: lines are trimmed and joined with a single space. */
export function normalizeJsxText(raw) {
  const lines = raw.split(/\r?\n/);
  if (lines.length === 1) return raw;
  const kept = [];
  lines.forEach((line, index) => {
    let value = line;
    if (index > 0) value = value.replace(/^[ \t]+/, "");
    if (index < lines.length - 1) value = value.replace(/[ \t]+$/, "");
    if (value) kept.push(value);
  });
  return kept.join(" ");
}

const TAILWIND_TOKEN = /^!?-?(?:[a-z0-9]+:)*[a-z0-9]+(?:-[a-zA-Z0-9.%/#()[\]_,]+|\[[^\]]+\])*(?:\/\d+)?$/;
function looksLikeClassList(text) {
  const tokens = text.trim().split(/\s+/);
  if (!tokens.every((token) => TAILWIND_TOKEN.test(token))) return false;
  return tokens.some((token) => /[-:[]/.test(token)) || tokens.length === 1;
}

/** Heuristic: is this string text written for a person (French), not a code value? */
export function looksHuman(value) {
  const text = value.trim();
  if (!text || text.length > 2000) return false;
  if (!/\p{L}/u.test(text)) return false;
  if (/^(https?:|\/|#|\.\.?\/|data:|mailto:|tel:|blob:|wss?:)/.test(text)) return false;
  if (/^[\w.+-]+@[\w.-]+$/.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text)) return false;
  if (/^[a-z][a-zA-Z0-9]*$/.test(text)) return false;
  if (!/\s/.test(text) && /^[\w-]+([./:][\w-]+)+$/.test(text)) return false;
  if (/^[\d\s.,:%+\-/()hH]+$/.test(text)) return false;
  if (/^(dd|DD|yyyy|YYYY|HH|hh|MM)[^\p{L}]/u.test(text)) return false;
  if (/^(rgba?|hsla?|var|calc|linear-gradient|translate|scale|rotate|cubic-bezier)\(/.test(text)) return false;
  if (/[{};]\s*$/.test(text) && /:/.test(text) && !/[àâçéèêëîïôûùüÿœ]/i.test(text)) return false;
  if (/^[MmLlHhVvCcSsQqTtAaZz][\d\s.,-]/.test(text) && /\d/.test(text) && !/[aeiouy]{2}/i.test(text)) return false;
  if (!/[À-ÿœŒ]/.test(text) && looksLikeClassList(text)) return false;
  if (/^[a-z_]+(\.[a-z_]+)+$/i.test(text)) return false;
  return /\p{Ll}{2,}/u.test(text) || /[À-ÿ]/.test(text) || /\s/.test(text);
}

/** Converts a template literal into a "{0}" template and its expressions. */
export function templateParts(node, sourceFile) {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return { template: node.text, args: [] };
  let template = node.head.text;
  const args = [];
  node.templateSpans.forEach((span, index) => {
    template += `{${index}}${span.literal.text}`;
    args.push(span.expression.getText(sourceFile));
  });
  return { template, args };
}

export function templateStaticText(node) {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ");
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export { ts };
