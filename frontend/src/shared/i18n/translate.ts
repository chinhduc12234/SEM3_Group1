import { en } from "./messages.en";
import additional from "./messages.en.additional.json";

export type Locale = "vi" | "en";

export function detectLocale(acceptLanguage: string): Locale {
  const languages = acceptLanguage.split(",").map((entry) => {
    const [tag, quality] = entry.trim().toLowerCase().split(";");
    return { language: tag.split("-")[0], weight: quality ? Number(quality.trim().slice(2)) : 1 };
  });
  const preferred = languages
    .filter(({ language, weight }) => (language === "vi" || language === "en") && weight > 0)
    .sort((a, b) => b.weight - a.weight)[0]?.language;
  return preferred === "en" ? "en" : "vi";
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim().normalize("NFC");
const messages = new Map(
  Object.entries({ ...additional, ...en }).map(([source, result]) => [normalize(source), result.trim()]),
);

const vietnameseLetters = /[ăâđêôơư\u1ea0-\u1ef9áàãéèíìóòõúùý]/i;
const englishCopy = new Set(Array.from(messages.values(), normalize));
const vietnameseCopy = new Map<string, string | null>();
for (const [source, translation] of messages) {
  const key = normalize(translation);
  if (!vietnameseCopy.has(key)) vietnameseCopy.set(key, source);
  else if (vietnameseCopy.get(key) !== source) vietnameseCopy.set(key, null);
}

export function hasReviewedTranslation(text: string, locale: Locale) {
  const normalized = normalize(text);
  return messages.has(normalized) || (locale === "en" ? englishCopy.has(normalized) : !!vietnameseCopy.get(normalized));
}

export function needsAutomaticTranslation(source: string, translated: string, locale: Locale) {
  const original = normalize(source);
  if (hasReviewedTranslation(source, locale)) return false;
  if (locale === "vi") return true;
  const result = normalize(translated);
  if (englishCopy.has(result)) return false;
  // A translated template can still contain untranslated values from the API.
  return result === original || vietnameseLetters.test(result);
}

const templates = Array.from(messages.entries())
  .filter(([source]) => /\{\d+\}/.test(source))
  .map(([source, result]) => {
    const parts = source.split(/(\{\d+\})/);
    const placeholders: string[] = [];
    const pattern = parts.map((part) => {
      if (/^\{\d+\}$/.test(part)) {
        placeholders.push(part);
        return "([\\s\\S]+?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("");

    return {
      pattern: new RegExp("^" + pattern + "$"),
      placeholders,
      result,
      literalLength: source.replace(/\{\d+\}/g, "").length,
    };
  })
  .sort((a, b) => b.literalLength - a.literalLength);

function translateTemplate(text: string) {
  for (const { pattern, placeholders, result } of templates) {
    const match = pattern.exec(text);
    if (!match) continue;
    const values = new Map(placeholders.map((key, index) => [key, match[index + 1]]));
    return result.replace(/\{\d+\}/g, (key) => {
      const value = values.get(key) ?? key;
      const labels = value.split(", ").map((label) => messages.get(normalize(label)));
      return labels.every((label) => label !== undefined) ? labels.join(", ") : value;
    });
  }
}

export function translateText(text: string, locale: Locale, formatDisplayValues = false): string {
  const trimmed = normalize(text);
  if (locale === "vi") {
    if (messages.has(trimmed)) return text;
    const result = vietnameseCopy.get(trimmed);
    return result ? preserveOuterWhitespace(text, result) : text;
  }
  let result = messages.get(trimmed);
  const translateSegment = (part: string) => {
    const demoOwner = part.match(/^Owner Đã duyệt ([A-Z0-9]+)$/i);
    return messages.get(part) ?? (demoOwner ? `Approved owner ${demoOwner[1]}` : part);
  };
  if (result === undefined && vietnameseLetters.test(trimmed))
    result = translateTemplate(trimmed);
  if (result === undefined && trimmed.startsWith("Đại diện: "))
    result = `Representative: ${translateText(trimmed.slice("Đại diện: ".length), locale)}`;
  if (result === undefined && trimmed.includes(" · ")) {
    const translated = trimmed.split(" · ").map(translateSegment).join(" · ");
    if (translated !== trimmed) result = translated;
  }
  if (result === undefined) {
    const notificationMessage = trimmed.match(
      /^(.+)\. Mở hồ sơ để xem chi tiết và hướng dẫn xử lý\.$/,
    );
    const uploadError = trimmed.match(
      /^Tệp vượt dung lượng cho phép \((\d+(?:\.\d+)?) MB\) hoặc rỗng\.$/,
    );
    if (notificationMessage)
      result = `${notificationMessage[1]}. Open the profile for details and next steps.`;
    else if (uploadError)
      result = `The file is empty or exceeds the ${uploadError[1]} MB size limit.`;
  }
  if (result === undefined) {
    const page = trimmed.match(/^Trang (\d+)(?: \/ (\d+))?$/);
    const unread = trimmed.match(/^(\d+) chưa đọc$/);
    const campaignCount = trimmed.match(/^(\d+) chiến dịch$/);
    const profileCount = trimmed.match(/^(\d+) hồ sơ$/);
    const activeOrganizationCount = trimmed.match(/^(\d+) tổ chức đang hoạt động$/);
    const localizedDate = formatDisplayValues && trimmed.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:, (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
    );
    const localizedTime = formatDisplayValues && trimmed.match(/^(\d{1,2}):(\d{2})$/);
    const dateRange = formatDisplayValues && trimmed.match(/^(\d{1,2}\/\d{1,2}\/\d{4}) – (\d{1,2}\/\d{1,2}\/\d{4})$/);
    const groupedNumber = formatDisplayValues && trimmed.match(/^(-?\d{1,3}(?:\.\d{3})+(?:,\d+)?)(?:\s*(VNĐ|VND|₫|đ))?$/);
    if (page) result = `Page ${page[1]}${page[2] ? ` / ${page[2]}` : ""}`;
    else if (unread) result = `${unread[1]} unread`;
    else if (campaignCount) {
      const count = Number(campaignCount[1]);
      result = count.toLocaleString("en-US") + (count === 1 ? " campaign" : " campaigns");
    }
    else if (activeOrganizationCount) result = `${activeOrganizationCount[1]} active organizations`;
    else if (profileCount) result = `${Number(profileCount[1]).toLocaleString("en-US")} records`;
    else if (dateRange) {
      result = `${translateText(dateRange[1], locale, true)} – ${translateText(dateRange[2], locale, true)}`;
    } else if (localizedDate && Number(localizedDate[2]) >= 1 && Number(localizedDate[2]) <= 12) {
      const [, day, month, year, hour, minute, second] = localizedDate;
      const date = `${Number(month)}/${Number(day)}/${year}`;
      if (hour === undefined) result = date;
      else {
        const dateTime = new Date(
          Number(year),
          Number(month) - 1,
          Number(day),
          Number(hour),
          Number(minute),
          Number(second || 0),
        );
        result = `${date}, ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", ...(second ? { second: "2-digit" } : {}), hour12: true }).format(dateTime)}`;
      }
    } else if (localizedTime) {
      const dateTime = new Date();
      dateTime.setHours(Number(localizedTime[1]), Number(localizedTime[2]), 0, 0);
      result = new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(dateTime);
    } else if (groupedNumber) {
      const [whole, fraction] = groupedNumber[1].split(",");
      result = whole.replace(/\./g, ",") + (fraction ? `.${fraction}` : "") + (groupedNumber[2] ? " VND" : "");
    }
  }
  if (result === undefined) return text;
  return preserveOuterWhitespace(text, result);
}

function preserveOuterWhitespace(text: string, result: string) {
  const start = text.match(/^\s*/)?.[0] ?? "";
  const end = text.match(/\s*$/)?.[0] ?? "";
  return `${start}${result}${end}`;
}
