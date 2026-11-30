"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "./LocaleProvider";
import { hasEnglishTranslation, translateText } from "./translate";

const attributes = ["aria-label", "aria-description", "placeholder", "title", "alt", "label"];
const attributeSelector = attributes.map((name) => "[" + name + "]").join(",");
const excluded = 'script, style, code, pre, textarea, [contenteditable]:not([contenteditable="false"]), [translate="no"], [data-ga-language-switch]';
const identifier = /^(?:[^\s@]+@[^\s@]+|https?:\/\/\S+|\S+\.(?:pdf|docx?|xlsx?|png|jpe?g|webp|zip))$/i;
const cachePrefix = "giveaid-ai-v3:";
const translations = new Map<string, string>();
const batchLimit = 8;
const characterLimit = 12000;
const textLimit = 10000;

type Applied = { node: Text | Element; attribute?: string; source: string; result: string };
type Target = Pick<Applied, "node" | "attribute">;

function read({ node, attribute }: Target) {
  return attribute ? (node as Element).getAttribute(attribute) : node.nodeValue;
}

function write({ node, attribute }: Target, value: string) {
  if (attribute) (node as Element).setAttribute(attribute, value);
  else node.nodeValue = value;
}

export function AutomaticTranslation() {
  const { locale } = useLocale();
  const pathname = usePathname();

  useLayoutEffect(() => {
    const changes = new Map<Node, Map<string, Applied>>();
    const pending = new Set<string>();
    const failed = new Set<string>();
    const queue = new Set<string>();
    const controller = new AbortController();
    let activeRequests = 0;
    let frame = 0;

    function schedule() {
      if (frame || controller.signal.aborted) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
    }

    function drain() {
      while (!controller.signal.aborted && activeRequests < 3 && queue.size) {
        const texts: string[] = [];
        let characters = 0;
        for (const text of queue) {
          if (texts.length === batchLimit || characters + text.length > characterLimit) break;
          texts.push(text);
          characters += text.length;
          queue.delete(text);
        }
        activeRequests++;
        void fetch("/campaign-translation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texts, locale }),
          signal: controller.signal,
        })
          .then(async (response) => {
            if (!response.ok) return;
            const values: unknown = (await response.json())?.texts;
            if (!Array.isArray(values) || values.length !== texts.length) return;
            for (const [index, text] of texts.entries()) {
              const value = values[index];
              if (typeof value !== "string" || !value.trim()) continue;
              const key = cachePrefix + locale + ":" + text;
              if (translations.size >= 1000) translations.delete(translations.keys().next().value!);
              translations.set(key, value);
            }
            schedule();
          })
          .catch(() => undefined)
          .finally(() => {
            activeRequests--;
            for (const text of texts) {
              if (!translations.has(cachePrefix + locale + ":" + text)) failed.add(text);
            }
            schedule();
            drain();
          });
      }
    }

    function localize(target: Target, owner: Element) {
      const source = read(target);
      if (!source) return;
      const slot = target.attribute ?? "";
      const previous = changes.get(target.node)?.get(slot);
      if (previous?.result === source) return;
      changes.get(target.node)?.delete(slot);
      const text = source.trim().normalize("NFC");
      if (!text) return;
      let result = translateText(source, locale, !target.attribute);
      const publicMode = owner.closest("[data-public-translation]")?.getAttribute("data-public-translation");
      const hasPublishedCopy = publicMode === "" || (publicMode === "attributes" && target.attribute);
      if (hasPublishedCopy && (locale !== "en" || !hasEnglishTranslation(text)) && !owner.closest("input") &&
        !identifier.test(text) && /\p{L}/u.test(text) && text.length <= textLimit) {
        const key = cachePrefix + locale + ":" + text;
        const translated = translations.get(key);
        if (translated === undefined && !pending.has(text)) {
          pending.add(text);
          queue.add(text);
        }
        // Wait for the full translation so later scans still see the original input.
        if (translated === undefined && !failed.has(text)) return;
        if (translated !== undefined && translated !== text) result = translated;
      }
      const visible = source.replace(/\S[\s\S]*\S|\S/, () => result.trim());
      if (visible === source) return;
      let entries = changes.get(target.node);
      if (!entries) changes.set(target.node, entries = new Map());
      entries.set(slot, { ...target, source, result: visible });
      write(target, visible);
    }

    function scan() {
      for (const node of changes.keys()) {
        if (!node.isConnected) changes.delete(node);
      }
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement;
        if (owner && !owner.closest(excluded) && !owner.matches("option:not([value])"))
          localize({ node: node as Text }, owner);
      }
      for (const node of document.body.querySelectorAll(attributeSelector)) {
        if (node.closest(excluded)) continue;
        for (const attribute of attributes) localize({ node, attribute }, node);
      }
      drain();
    }

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...attributes, "translate", "data-public-translation"],
    });
    scan();
    return () => {
      observer.disconnect();
      controller.abort();
      cancelAnimationFrame(frame);
      for (const entries of changes.values()) {
        for (const entry of entries.values()) {
          if (read(entry) === entry.result) write(entry, entry.source);
        }
      }
    };
  }, [locale, pathname]);

  return null;
}
