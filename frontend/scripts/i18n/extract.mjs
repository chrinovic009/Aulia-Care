/* global process, console */
// Lists every French text the interface can show, from the frontend and from
// the messages the API sends back, and compares them with the English dictionary.
//   node scripts/i18n/extract.mjs            -> writes scripts/i18n/missing.json (texts without English)
//   node scripts/i18n/extract.mjs --check    -> fails when a text has no English translation
//   node scripts/i18n/extract.mjs --prune    -> also removes dictionary entries no longer used
import path from "node:path";
import {
  BACKEND_SRC, EN_FILE, FRONTEND_ROOT, SRC, listSourceFiles, looksHuman, parse, readJson, templateParts, templateStaticText, ts, writeJson,
} from "./shared.mjs";

const NON_TEXT_CALLEES = new Set([
  "fetch", "apiFetch", "apiGet", "apiPost", "apiPatch", "apiPut", "apiDelete", "request", "get", "post", "put", "patch", "delete",
  "clsx", "cn", "twMerge", "classNames", "navigate", "Navigate", "getItem", "setItem", "removeItem", "querySelector",
  "querySelectorAll", "getElementById", "addEventListener", "removeEventListener", "dispatchEvent", "CustomEvent", "includes",
  "startsWith", "endsWith", "indexOf", "split", "replace", "replaceAll", "match", "test", "localeCompare", "has", "createElement",
  "setAttribute", "getAttribute", "log", "warn", "debug", "info", "Date", "RegExp", "URL", "URLSearchParams", "append", "set",
  "require", "Logger", "Injectable", "Controller", "Get", "Post", "Patch", "Put", "Delete", "Roles", "Matches", "SetMetadata",
  "Query", "Param", "Body", "Header", "UseGuards", "ApiProperty", "Cron", "OnEvent", "emit", "on", "to", "join",
]);
const NON_TEXT_ATTRIBUTES = /^(className|class|id|name|type|href|to|key|value|defaultValue|variant|size|color|icon|role|style|htmlFor|autoComplete|inputMode|pattern|accept|method|target|rel|src|lang|dir|form|tone|kind|mode|align|position|data-.*|step|min|max|width|height|viewBox|fill|stroke|d|xmlns|path|route|testId|layout|status|state|level|severity|theme|format|as)$/;

function calleeName(call) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return "";
}

/** Is this string literal used as data (key, comparison, CSS, URL...) rather than shown? */
function isDataPosition(node) {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) return true;
  if (ts.isLiteralTypeNode(parent)) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isPropertySignature(parent) || ts.isEnumMember(parent) && parent.name === node) return true;
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return true;
  if (ts.isCaseClause(parent)) return true;
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind;
    if ([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword].includes(op)) return true;
  }
  if (ts.isJsxAttribute(parent) && NON_TEXT_ATTRIBUTES.test(parent.name.getText())) return true;
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) && NON_TEXT_ATTRIBUTES.test(parent.parent.name.getText())) return true;
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression !== node) {
    const name = ts.isNewExpression(parent) ? parent.expression.getText() : calleeName(parent);
    if (NON_TEXT_CALLEES.has(name)) return true;
    if (["tx", "tr"].includes(name)) return false;
  }
  if (ts.isPropertyAssignment(parent) && /^(className|class|href|path|url|endpoint|route|to|icon|key|id|color|tone|variant|type|kind|code|slug|status|value|accept|pattern|format|mode|method|field|name)$/.test(parent.name.getText())) return true;
  if (ts.isDecorator(parent) || (parent.parent && ts.isDecorator(parent.parent))) return true;
  return false;
}

function collect(file, keys, { backend = false } = {}) {
  const source = parse(file);
  const add = (text, origin) => {
    const key = text.trim().replace(/\s+/g, (space) => (space.includes("\n") ? " " : space));
    if (!key || !/\p{L}/u.test(key)) return;
    if (!keys.has(key)) keys.set(key, origin);
  };
  const where = (node) => `${path.relative(path.resolve(FRONTEND_ROOT, ".."), file).replace(/\\/g, "/")}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;

  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["tx", "tr"].includes(node.expression.text)) {
      const first = node.arguments[0];
      if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) add(first.text, where(first));
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (looksHuman(node.text) && !isDataPosition(node) && (!backend || isBackendMessage(node))) add(node.text, where(node));
    } else if (ts.isTemplateExpression(node)) {
      const staticText = templateStaticText(node);
      if (looksHuman(staticText) && /\p{L}{3,}/u.test(staticText) && !isDataPosition(node) && (!backend || isBackendMessage(node))) {
        const { template } = templateParts(node, source);
        // A template made only of slots and punctuation is not a sentence.
        if (/\p{L}{2,}/u.test(template.replace(/\{\d+\}/g, ""))) add(template, where(node));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/** Backend: only texts sent to the user (exception messages and labelled fields). */
function isBackendMessage(node) {
  for (let current = node.parent, depth = 0; current && depth < 6; current = current.parent, depth += 1) {
    if (ts.isNewExpression(current) && /(Exception|Error)$/.test(current.expression.getText())) return true;
    if (ts.isThrowStatement(current)) return true;
    if (ts.isPropertyAssignment(current) && /^(message|messages|label|title|reason|hint|detail|description|warning|warnings|error|errors|blocking|blockers|summary|note|text|advice|recommendation|kindLabel|statusLabel|action|explanation)$/.test(current.name.getText())) return true;
    if (ts.isReturnStatement(current) || ts.isBlock(current) || ts.isSourceFile(current)) return false;
  }
  return false;
}

const args = new Set(process.argv.slice(2));
const keys = new Map();
for (const file of listSourceFiles(SRC)) collect(file, keys);
for (const file of listSourceFiles(BACKEND_SRC)) collect(file, keys, { backend: true });

const dictionary = readJson(EN_FILE, {});
const missing = {};
for (const [key, origin] of [...keys].sort(([a], [b]) => a.localeCompare(b, "fr"))) {
  if (dictionary[key] === undefined) missing[key] = origin;
}
const unused = Object.keys(dictionary).filter((key) => !keys.has(key));
console.log(`${keys.size} textes, ${Object.keys(dictionary).length} traductions, ${Object.keys(missing).length} sans traduction anglaise, ${unused.length} inutilisées.`);

if (args.has("--prune") && unused.length) {
  for (const key of unused) delete dictionary[key];
  writeJson(EN_FILE, Object.fromEntries(Object.entries(dictionary).sort(([a], [b]) => a.localeCompare(b, "fr"))));
}
if (args.has("--check")) {
  if (Object.keys(missing).length) {
    for (const [key, origin] of Object.entries(missing).slice(0, 40)) console.log(`  ${origin}  ${JSON.stringify(key)}`);
    process.exit(1);
  }
} else {
  writeJson(path.join(FRONTEND_ROOT, "scripts/i18n/missing.json"), missing);
}
