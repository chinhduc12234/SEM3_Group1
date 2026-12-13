import assert from "node:assert/strict";

const base = process.env.GIVEAID_URL ?? "http://localhost:8081";
const translate = (text, headers = {}) => fetch(base + "/feed-translation", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify({ text }),
  signal: AbortSignal.timeout(25000),
});

async function english(text) {
  const result = await translate(text);
  assert.equal(result.status, 200, await result.clone().text());
  const { text: translation } = await result.json();
  assert.ok(translation.trim());
  assert.ok(!translation.includes("▁"), "The tokenizer marker leaked into the visible copy");
  return translation;
}

const source = "Chúng tôi sẽ phát 120 suất ăn cho trẻ em vào sáng mai.\n\n[TEST] https://example.org/vi?q=1";
const rendered = await english(source);
assert.notEqual(rendered, source);
assert.match(rendered, /\b120\b/);
assert.match(rendered, /\b(?:meals|children)\b/i);
assert.ok(rendered.endsWith("\n\n[TEST] https://example.org/vi?q=1"));
assert.equal(await english(source), rendered);

const existingEnglish = "We are happy to help our neighbors. See you tomorrow!";
assert.equal(await english(existingEnglish), existingEnglish);
const longPost = "Ngày mai, chúng tôi sẽ phát cơm cho các em nhỏ tại trường học ".repeat(47).trim() + ".";
assert.ok(longPost.length <= 3000);
assert.ok((await english(longPost)).length > 1200, "The long post was truncated");
assert.equal((await translate("   ")).status, 400);
assert.equal((await translate("a".repeat(3001))).status, 400);
assert.equal((await translate(source, { "Sec-Fetch-Site": "cross-site" })).status, 403);
console.log("PASS feed translation, formatting, English input, long posts, and invalid requests");
