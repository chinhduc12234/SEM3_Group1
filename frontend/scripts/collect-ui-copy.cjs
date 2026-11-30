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
  const reviewed = {};
  const output = ts.transpileModule(fs.readFileSync(path.join(directory, "messages.en.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", output)(reviewed);
  const messages = { ...require(path.join(directory, "messages.en.additional.json")), ...reviewed.en };
  const placeholders = (text) => (text.match(/\{\d+\}/g) ?? []).sort().join();
  const invalid = sourceCopy.filter((source) =>
    !Object.hasOwn(messages, source) || !messages[source].trim() ||
    placeholders(source) !== placeholders(messages[source])
  );
  if (invalid.length) {
    console.error(invalid.join("\n"));
    console.error(`${invalid.length} source strings are missing a valid English translation.`);
    process.exitCode = 1;
  } else {
    console.log(`Checked English translations for ${sourceCopy.length} source strings.`);
  }
}
