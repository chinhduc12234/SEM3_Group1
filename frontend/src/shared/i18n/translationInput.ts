import type { Locale } from "./translate";

export const translationVersion = "bilingual-2";

const englishWords = new Set("a an and are as at be been before can could does during for from had has have how if in is it its may must of on or our please should that the their them there these they this those through to until was we were when where which will with would you your".split(" "));
const englishDescription = new Set("about access activities active activity application assigned assignments assistance available clean development education environment food fundraising health healthcare information local management members organization organizations projects programs relief safe school services training water workspace books campaign center centre children community demo description donation finding group hand help location people reading receive registration schedule session simulated support testing tomorrow volunteer ward".split(" "));
const vietnameseWords = new Set("bạn buổi các cần cho chưa chúng chiến của cộng có dịch đóng được đây đến địa đã để điểm đang giao góp gửi hồ hoặc khi không là mọi một nguyện ngày người những nhóm nội này nơi phải rồi sau sẽ sơ sách số tham tháng theo thể thực trên trong trước tuyển tình và với về xem xử yêu".split(" "));

// Require several signals so proper names, brands and shared words can remain unchanged.
export function containsSourceLanguage(text: string, source: Locale) {
  const sentences = text.replace(/\[\[GA\d+\]\]/g, " ").split(/[.!?;:\r\n]+/);
  return sentences.some((sentence) => {
    const words = (sentence.normalize("NFC").toLowerCase().match(/\p{L}+/gu) ?? []);
    const vietnamese = words.filter((word) => vietnameseWords.has(word)).length;
    const english = words.filter((word) => englishWords.has(word)).length;
    const description = words.filter((word) => englishDescription.has(word)).length;
    if (source === "vi") return vietnamese >= 2 && vietnamese >= english;
    return (english > vietnamese && english >= 1 && english + description >= 3 && (english >= 2 || description >= 2)) ||
      (vietnamese === 0 && words.length >= 2 && description >= Math.max(2, Math.ceil(words.length / 2)));
  });
}

export function oppositeLocale(locale: Locale): Locale {
  return locale === "en" ? "vi" : "en";
}

const chunkLimit = 2000;
const protectedValue = /(?:https?:\/\/|www\.)[^\s<>"()]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|[^\s<>/\\]+\.(?:pdf|docx?|xlsx?|png|jpe?g|webp|zip)\b|(?<![\p{L}\p{N}])\+?\d(?:[ .()-]?\d){6,}(?![\p{L}\p{N}])|(\b[A-Z\d]+(?:[-_][A-Z\d]+)+\b)|\[\[GA\d+\]\]|\$?\{\{[\w.]+\}\}|\$?\{[\w.]+\}|%(?:\d+\$)?[sdif]/giu;
const tokenPattern = /\[\[GA\d+\]\]/g;
const singleCode = /^(?:API|HTML|CSS|OTP|CCCD|VND|USD|GPS|PDF|JPEG|PNG|[A-Z]+\d[A-Z\d-]*)$/;
type Part = { text: string; translate: boolean };

export function prepareTranslation(source: string) {
  const parts: Part[] = [];
  const protectedText = new Map<string, string>();
  if (singleCode.test(source) || !/\p{L}/u.test(source)) {
    return { parts: [{ text: source, translate: false }], protectedText };
  }

  const masked = source.replace(protectedValue, (value, code: string | undefined) => {
    if (code && code !== code.toUpperCase()) return value;
    let token: string;
    let index = protectedText.size;
    do {
      token = "[[GA" + index++ + "]]";
    } while (source.includes(token) || protectedText.has(token));
    protectedText.set(token, value);
    return token;
  });

  function add(text: string) {
    const core = text.trim();
    if (!core) {
      if (text) parts.push({ text, translate: false });
      return;
    }
    const offset = text.indexOf(core);
    if (offset) parts.push({ text: text.slice(0, offset), translate: false });
    parts.push({ text: core, translate: /\p{L}/u.test(core.replace(tokenPattern, "")) });
    const suffix = text.slice(offset + core.length);
    if (suffix) parts.push({ text: suffix, translate: false });
  }

  // Keep paragraph breaks and split long lines at word boundaries when possible.
  for (let line of masked.split(/(\r\n|\r|\n)/)) {
    while (line.length > chunkLimit) {
      let end = line.slice(0, chunkLimit).search(/\s\S*$/);
      if (end <= 0) end = chunkLimit;
      const tokenStart = line.lastIndexOf("[[GA", end - 1);
      if (tokenStart >= 0 && line.indexOf("]]", tokenStart) + 2 > end) end = tokenStart || end;
      if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--;
      add(line.slice(0, end));
      line = line.slice(end);
    }
    add(line);
  }
  return { parts, protectedText };
}

export function hasSameProtectedTokens(source: string, translated: string) {
  const expected = (source.match(tokenPattern) ?? []).sort();
  const actual = (translated.match(tokenPattern) ?? []).sort();
  return expected.length === actual.length && expected.every((token, index) => token === actual[index]);
}

export function restoreProtectedText(result: string, protectedText: Map<string, string>) {
  if (!protectedText.size) return result;
  const restored = new Set<string>();
  let invalid = false;
  const text = result.replace(tokenPattern, (token) => {
    const value = protectedText.get(token);
    if (value === undefined || restored.has(token)) invalid = true;
    restored.add(token);
    return value ?? token;
  });
  return invalid || restored.size !== protectedText.size ? undefined : text;
}
