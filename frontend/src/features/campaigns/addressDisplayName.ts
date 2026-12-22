import type { Locale } from "@/shared/i18n/translate";

// Keep the official address in the data model and transliterate its label for English UI.
export function addressDisplayName(name: string, locale: Locale): string {
  if (locale === "vi") return name;
  const ascii = name.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D");
  const prefixes = [
    ["Thanh pho", "City"], ["Tinh", "Province"], ["Quan", "District"],
    ["Huyen", "District"], ["Thi xa", "Town"], ["Thi tran", "Town"],
    ["Phuong", "Ward"], ["Xa", "Commune"], ["Dac khu", "Special Zone"],
  ] as const;
  for (const [prefix, suffix] of prefixes) {
    if (ascii.toLowerCase().startsWith(prefix.toLowerCase() + " "))
      return `${ascii.slice(prefix.length + 1)} ${suffix}`;
  }
  return ascii;
}
