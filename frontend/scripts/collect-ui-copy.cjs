const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.join(__dirname, "../src");
const copy = new Set();
const vietnamese = /[ăâđêôơư\u1ea0-\u1ef9áàãéèíìóòõúùý]/i;

function add(text) {
  const normalized = text.replace(/\s+/g, " ").trim().normalize("NFC");
  if (vietnamese.test(normalized) && !/[<>\\]/.test(normalized)) copy.add(normalized);
}

function read(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "i18n") read(file);
    } else if (/\.tsx?$/.test(entry.name)) {
      const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isJsxText(node)) add(node.text);
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text);
        if (ts.isTemplateExpression(node)) {
          const template = node.head.text + node.templateSpans.map((span, index) =>
            "{" + index + "}" + span.literal.text
          ).join("");
          add(template);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
}

read(root);

// API errors and notification text are also shown in the frontend.
function readServerCopy(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!["bin", "obj", "Migrations"].includes(entry.name)) readServerCopy(file);
    } else if (entry.name.endsWith(".cs")) {
      const source = fs.readFileSync(file, "utf8");
      for (const line of source.split(/\r?\n/)) {
        if (/^\s*\/\/|\bLog(?:Error|Information|Warning|Debug|Trace)\s*\(/.test(line)) continue;
        for (const match of line.matchAll(/(\$?)"((?:\\.|\{[^{}\r\n]*\}|[^"\\{}\r\n])*)"/g)) {
          let index = 0;
          add(match[1] ? match[2].replace(/\{[^{}]+\}/g, () => "{" + index++ + "}") : match[2]);
        }
      }
    }
  }
}

const backend = path.join(root, "../../backend");
if (fs.existsSync(backend)) readServerCopy(backend);
const sourceCopy = [...copy].sort();
if (!process.argv.includes("--check")) {
  process.stdout.write(JSON.stringify(sourceCopy) + "\n");
} else {
  const directory = path.join(root, "shared/i18n");
  const messages = new Map();
  const invalid = [];
  const identical = [];
  const normalize = (text) => text.trim().replace(/\s+/g, " ").normalize("NFC");
  const placeholders = (text) => (text.match(/\$?\{\{[\w.]+\}\}|\$?\{[\w.]+\}|%(?:\d+\$)?[sdif]/g) ?? []).sort().join("|");
  const tags = (text) => (text.match(/<\/?[a-z][^>]*>/gi) ?? []).join("|");

  function addPair(source, target, file, node) {
    const key = normalize(source);
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    const location = path.basename(file.fileName) + ":" + line;
    if (!key || !target.trim() || placeholders(source) !== placeholders(target) || tags(source) !== tags(target)) {
      invalid.push(location + ": empty text or mismatched placeholders/tags: " + key);
    }
    if (messages.has(key)) invalid.push(location + ": duplicate source key: " + key);
    messages.set(key, target);
    if (key === normalize(target)) identical.push(key);
  }

  const reviewedPath = path.join(directory, "messages.en.ts");
  const reviewed = ts.createSourceFile(reviewedPath, fs.readFileSync(reviewedPath, "utf8"), ts.ScriptTarget.Latest, true);
  function readPairs(node) {
    if (ts.isCallExpression(node) && node.expression.getText(reviewed) === "Object.fromEntries") {
      for (const pair of node.arguments[0].elements) {
        addPair(pair.elements[0].text, pair.elements[1].text, reviewed, pair);
      }
      return;
    }
    ts.forEachChild(node, readPairs);
  }
  readPairs(reviewed);
  const supplementalPath = path.join(directory, "messages.en.additional.json");
  const supplemental = ts.parseJsonText(supplementalPath, fs.readFileSync(supplementalPath, "utf8"));
  for (const property of supplemental.statements[0].expression.properties) {
    addPair(property.name.text, property.initializer.text, supplemental, property);
  }

  const missing = sourceCopy.filter((source) => !messages.has(source));
  if (invalid.length) console.error(invalid.join("\n"));
  if (missing.length) console.error(missing.map((source) => "Missing EN: " + source).join("\n"));
  console.log("Catalog pairs: " + messages.size + ". Extracted strings: " + sourceCopy.length +
    ". Missing: " + missing.length + ". Invalid or duplicate: " + invalid.length + ".");
  if (identical.length) console.log("Identical pairs for review: " + identical.join(" | "));
  if (invalid.length || missing.length) process.exitCode = 1;
}
