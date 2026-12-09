/* global process, console */
// One-shot (idempotent) codemod: routes every French interface text through
// the i18n helpers (tx / txn / tr / appLocale) so it can be shown in English.
//   node scripts/i18n/codemod.mjs [--dry] [files...]
import fs from "node:fs";
import path from "node:path";
import {
  I18N_DIR, SRC, TEXT_ATTRIBUTES, decodeEntities, listSourceFiles, looksHuman, normalizeJsxText, parse, templateParts,
  templateStaticText, ts,
} from "./shared.mjs";

const HELPERS = new Set(["tx", "txn", "tr", "appLocale"]);
const NON_TEXT_CALLS = new Set(["map", "filter", "flatMap", "reverse", "slice", "sort", "concat", "entries", "keys", "values", "toSorted"]);
const DIALOGS = new Set(["alert", "confirm", "prompt"]);
const SKIP_PARENT_TAGS = new Set(["style", "script", "code", "pre", "kbd", "samp"]);

function tagName(element, sourceFile) {
  const opening = ts.isJsxElement(element) ? element.openingElement : element;
  return opening.tagName.getText(sourceFile);
}

function transformFile(file, original) {
  const sourceFile = parse(file, original);
  const edits = []; // { pos, text, kind: 'open'|'close'|'replace', end?, depth }
  const used = new Set();

  const wrap = (node, fn, depth) => {
    used.add(fn);
    edits.push({ pos: node.getStart(sourceFile), text: `${fn}(`, kind: "open", depth });
    edits.push({ pos: node.getEnd(), text: ")", kind: "close", depth });
  };
  const replace = (start, end, text) => edits.push({ pos: start, end, text, kind: "replace", depth: 0 });
  const isHelperCall = (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && HELPERS.has(node.expression.text);

  /** Routes an expression whose value is displayed text through the translator. */
  const wrapText = (expr, depth, { attribute = false } = {}) => {
    if (!expr) return;
    if (ts.isParenthesizedExpression(expr)) return wrapText(expr.expression, depth + 1, { attribute });
    if (ts.isStringLiteral(expr)) {
      if (/\p{L}/u.test(expr.text)) wrap(expr, "tx", depth);
      return;
    }
    if (ts.isNoSubstitutionTemplateLiteral(expr) || ts.isTemplateExpression(expr)) {
      if (!looksHuman(templateStaticText(expr)) && !ts.isNoSubstitutionTemplateLiteral(expr)) {
        if (!/\p{L}{2,}/u.test(templateStaticText(expr))) return;
      }
      if (ts.isNoSubstitutionTemplateLiteral(expr)) {
        if (/\p{L}/u.test(expr.text)) wrap(expr, "tx", depth);
        return;
      }
      if (/^\s*(?:[a-z0-9-]+:?)+(\s|$)/.test(expr.head.text) && /\b(bg|text|px|py|rounded|border|flex|grid|w|h)-/.test(templateStaticText(expr))) return;
      const { template, args } = templateParts(expr, sourceFile);
      used.add("tr");
      replace(expr.getStart(sourceFile), expr.getEnd(), `tr(${JSON.stringify(template)}${args.map((a) => `, ${a}`).join("")})`);
      return;
    }
    if (ts.isConditionalExpression(expr)) {
      wrapText(expr.whenTrue, depth + 1, { attribute });
      wrapText(expr.whenFalse, depth + 1, { attribute });
      return;
    }
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) return wrapText(expr.right, depth + 1, { attribute });
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
        wrapText(expr.left, depth + 1, { attribute });
        wrapText(expr.right, depth + 1, { attribute });
        return;
      }
      if (op === ts.SyntaxKind.PlusToken) return wrap(expr, "txn", depth);
      return;
    }
    if (isHelperCall(expr)) return;
    if (ts.isCallExpression(expr)) {
      const callee = expr.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
      if (NON_TEXT_CALLS.has(name) || /^(render|use)[A-Z]/.test(name) || name === "createPortal") return;
      return wrap(expr, "txn", depth);
    }
    if (ts.isIdentifier(expr)) {
      if (expr.text === "undefined" || expr.text === "children") return;
      return wrap(expr, "txn", depth);
    }
    if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr) || ts.isNonNullExpression(expr)) {
      if (ts.isPropertyAccessExpression(expr) && ["children", "length", "id"].includes(expr.name.text)) return;
      return wrap(expr, "txn", depth);
    }
    void attribute;
  };

  const visit = (node, insideSkippedTag) => {
    if (isHelperCall(node)) { // already translated: only look inside its arguments
      ts.forEachChild(node, (child) => visit(child, insideSkippedTag));
      return;
    }
    if (ts.isJsxElement(node)) {
      const skip = insideSkippedTag || SKIP_PARENT_TAGS.has(tagName(node, sourceFile));
      visit(node.openingElement, skip);
      node.children.forEach((child) => visit(child, skip));
      return;
    }
    if (ts.isJsxText(node)) {
      if (insideSkippedTag) return;
      const raw = node.getFullText(sourceFile);
      const start = node.getFullStart();
      const lead = raw.match(/^\s*/)[0];
      const trail = raw.slice(lead.length).match(/\s*$/)[0];
      const middle = raw.slice(lead.length, raw.length - trail.length);
      if (!middle || !/\p{L}/u.test(middle)) return;
      const text = decodeEntities(normalizeJsxText(middle));
      used.add("tx");
      replace(start + lead.length, start + raw.length - trail.length, `{tx(${JSON.stringify(text)})}`);
      return;
    }
    if (ts.isJsxExpression(node) && node.expression) {
      const parent = node.parent;
      if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) {
        if (!insideSkippedTag) wrapText(node.expression, 0);
      } else if (ts.isJsxAttribute(parent)) {
        const name = parent.name.getText(sourceFile);
        if (TEXT_ATTRIBUTES.has(name)) wrapText(node.expression, 0, { attribute: true });
      }
      ts.forEachChild(node, (child) => visit(child, insideSkippedTag));
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const name = node.name.getText(sourceFile);
      const value = node.initializer;
      if (TEXT_ATTRIBUTES.has(name) && /\p{L}/u.test(value.text)) {
        used.add("tx");
        replace(value.getStart(sourceFile), value.getEnd(), `{tx(${JSON.stringify(decodeEntities(value.text))})}`);
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "window" ? callee.name.text : "";
      if (DIALOGS.has(name) && node.arguments[0]) wrapText(node.arguments[0], 0);
    }
    if (ts.isStringLiteral(node) && node.text === "fr-FR" && !ts.isImportDeclaration(node.parent) && !ts.isLiteralTypeNode(node.parent)) {
      used.add("appLocale");
      replace(node.getStart(sourceFile), node.getEnd(), "appLocale()");
      return;
    }
    ts.forEachChild(node, (child) => visit(child, insideSkippedTag));
  };
  visit(sourceFile, false);
  if (!edits.length) return null;

  // Apply from the end. At one position: inner openers first (so the outer one ends first in text), outer closers first.
  edits.sort((a, b) => {
    if (a.pos !== b.pos) return b.pos - a.pos;
    const rank = (e) => (e.kind === "close" ? 0 : e.kind === "replace" ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.kind === "open") return b.depth - a.depth;
    if (a.kind === "close") return a.depth - b.depth;
    return 0;
  });
  // Edits nested in a replaced range are left for the next pass (the replacement copies the original text).
  const ranges = edits.filter((e) => e.kind === "replace").map((e) => [e.pos, e.end, e]);
  const nested = (edit) => ranges.some(([s, e, owner]) => owner !== edit && (edit.kind === "replace"
    ? edit.pos >= s && edit.end <= e && (edit.pos > s || edit.end < e)
    : edit.pos > s && edit.pos < e));
  let text = original;
  for (const edit of edits.filter((e) => !nested(e))) {
    if (edit.kind === "replace") text = text.slice(0, edit.pos) + edit.text + text.slice(edit.end);
    else text = text.slice(0, edit.pos) + edit.text + text.slice(edit.pos);
  }
  return { text: addImport(file, text, used), used };
}

function addImport(file, text, used) {
  let relative = path.relative(path.dirname(file), I18N_DIR).replace(/\\/g, "/");
  if (!relative.startsWith(".")) relative = `./${relative}`;
  const sourceFile = parse(file, text);
  const existing = sourceFile.statements.find((s) => ts.isImportDeclaration(s) && /\/i18n["']$/.test(s.moduleSpecifier.getText(sourceFile)));
  void used;
  const names = new Set([...HELPERS].filter((name) => new RegExp(`(^|[^\\w.$])${name}\\(`).test(text)));
  if (!names.size) return text;
  if (existing) {
    const statement = `import { ${[...names].sort().join(", ")} } from "${relative}";`;
    return text.slice(0, existing.getStart(sourceFile)) + statement + text.slice(existing.getEnd());
  }
  const statement = `import { ${[...names].sort().join(", ")} } from "${relative}";\n`;
  const imports = sourceFile.statements.filter((s) => ts.isImportDeclaration(s));
  if (!imports.length) {
    // Keep a leading directive or comment block at the top.
    return statement + text;
  }
  const last = imports[imports.length - 1];
  const end = last.getEnd();
  return `${text.slice(0, end)}\n${statement.trimEnd()}${text.slice(end)}`;
}

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const explicit = args.filter((a) => !a.startsWith("--")).map((a) => path.resolve(a));
const files = explicit.length ? explicit : listSourceFiles(SRC);
let changed = 0;
for (const file of files) {
  const before = fs.readFileSync(file, "utf8");
  let current = before;
  for (let pass = 0; pass < 6; pass += 1) {
    const result = transformFile(file, current);
    if (!result || result.text === current) break;
    current = result.text;
  }
  if (current === before) continue;
  changed += 1;
  if (!dry) fs.writeFileSync(file, current, "utf8");
}
console.log(`${dry ? "[dry] " : ""}${changed} fichier(s) modifié(s) sur ${files.length}.`);
