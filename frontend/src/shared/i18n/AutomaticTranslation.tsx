"use client";

import { useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "./LocaleProvider";
import { containsSourceLanguage, hasSameProtectedTokens, oppositeLocale, prepareTranslation, restoreProtectedText, translationVersion } from "./translationInput";
import { hasReviewedTranslation, needsAutomaticTranslation, translateText } from "./translate";
import styles from "./AutomaticTranslation.module.css";

const attributes = ["aria-label", "aria-description", "aria-valuetext", "placeholder", "title", "alt", "label"];
const attributeSelector = attributes.map((name) => "[" + name + "]").join(",");
const excluded = 'script, style, code, pre, kbd, samp, [contenteditable]:not([contenteditable="false"]), [translate="no"], [data-ga-language-switch]';
const cache = new Map<string, string>();
const batchLimit = 8;
const characterLimit = 12000;
const cacheLimit = 1000;
const retryDelays = [1000, 3000];

type Target = { node: Text | Element; attribute?: string };
type Applied = Target & { source: string; result: string; failed: boolean };
type BatchItem = { text: string; attempt: number };

function read({ node, attribute }: Target) {
  return attribute ? (node as Element).getAttribute(attribute) : node.nodeValue;
}

function write({ node, attribute }: Target, value: string) {
  if (attribute) (node as Element).setAttribute(attribute, value);
  else node.nodeValue = value;
}

export function AutomaticTranslation() {
  const { locale, t } = useLocale();
  const [failed, setFailed] = useState(false);
  const [retryID, setRetryID] = useState(0);
  const pathname = usePathname();

  useLayoutEffect(() => {
    const changes = new Map<Node, Map<string, Applied>>();
    const pending = new Set<string>();
    const results = new Map<string, string | null>();
    const queue = new Map<string, BatchItem>();
    const timers = new Set<number>();
    const controller = new AbortController();
    let activeRequests = 0;
    let frame = 0;
    let unavailable = false;
    let visibleFailure = false;
    const from = oppositeLocale(locale);

    function schedule() {
      if (frame || controller.signal.aborted) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
    }

    function cacheKey(text: string) {
      return [translationVersion, from, locale, text].join(":");
    }

    function finish(text: string, value: string | null) {
      pending.delete(text);
      results.set(text, value);
      if (value === null) return;

      if (cache.size >= cacheLimit) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(cacheKey(text), value);
    }

    function retry(items: BatchItem[]) {
      const delay = retryDelays[items[0].attempt];
      if (delay === undefined) {
        for (const { text } of items) finish(text, null);
        schedule();
        return;
      }
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        if (unavailable || controller.signal.aborted) return;
        for (const { text, attempt } of items) queue.set(text, { text, attempt: attempt + 1 });
        drain();
      }, delay);
      timers.add(timer);
    }

    async function requestBatch(items: BatchItem[]) {
      const texts = items.map(({ text }) => text);
      try {
        const response = await fetch("/campaign-translation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texts, locale, sourceLocale: from, retry: items[0].attempt > 0 }),
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null);
        if (controller.signal.aborted) return;

        if (payload?.code === "TRANSLATION_NOT_CONFIGURED") {
          unavailable = true;
          pending.clear();
          queue.clear();
          for (const timer of timers) clearTimeout(timer);
          timers.clear();
          schedule();
          return;
        }
        if (!response.ok) {
          if (response.status === 429 || response.status >= 500) retry(items);
          else {
            for (const text of texts) finish(text, null);
            schedule();
          }
          return;
        }

        const values: unknown = payload?.texts;
        if (!Array.isArray(values) || values.length !== texts.length) {
          retry(items);
          return;
        }
        const invalid: BatchItem[] = [];
        for (const [index, item] of items.entries()) {
          const value: unknown = values[index];
          if (typeof value === "string" && value.trim() && hasSameProtectedTokens(item.text, value) && !containsSourceLanguage(value, from)) {
            finish(item.text, value.trim());
          } else invalid.push(item);
        }
        if (invalid.length) retry(invalid);
        schedule();
      } catch {
        if (!controller.signal.aborted) retry(items);
      } finally {
        activeRequests--;
        drain();
      }
    }

    function drain() {
      while (!controller.signal.aborted && !unavailable && activeRequests < 3 && queue.size) {
        const items: BatchItem[] = [];
        let characters = 0;
        for (const [text, item] of queue) {
          if (items.length === batchLimit || characters + text.length > characterLimit) break;
          // Keep retries at the same attempt number within a batch.
          if (items.length && items[0].attempt !== item.attempt) break;
          items.push(item);
          characters += text.length;
          queue.delete(text);
        }
        activeRequests++;
        void requestBatch(items);
      }
    }

    function resolveText(text: string) {
      const scoped = results.get(text);
      if (scoped !== undefined) return scoped;

      const cached = cache.get(cacheKey(text));
      if (cached !== undefined) {
        results.set(text, cached);
        return cached;
      }
      if (unavailable) return null;
      if (!pending.has(text)) {
        pending.add(text);
        queue.set(text, { text, attempt: 0 });
      }
    }

    function localizeText(source: string, formatDisplayValues: boolean) {
      if (hasReviewedTranslation(source, locale)) return { result: translateText(source, locale, formatDisplayValues), failed: false };
      let failed = false;
      // UI lists often combine a date, place or status in one text node.
      // Translate each value so one known label cannot hide the rest.
      const segments = source.split(/([^\S\r\n]+·[^\S\r\n]+)/).map((segment) => {
        const result = translateText(segment, locale, formatDisplayValues);
        if (!needsAutomaticTranslation(segment, result, locale)) return result;

        const { parts, protectedText } = prepareTranslation(segment);
        const translated = parts.map(({ text, translate }) => {
          if (!translate) return text;
          const needsTranslation = containsSourceLanguage(text, from);
          // Avoid sending existing Vietnamese or English interface text through the opposite model.
          if (!needsTranslation && (locale === "vi" || !/[ăâđêôơưà-öø-ÿạ-ỹ]/iu.test(text))) return text;
          const translation = resolveText(text);
          if (translation === null) {
            if (needsTranslation) failed = true;
            return text;
          }
          return translation;
        });
        if (translated.some((part) => part === undefined)) return undefined;
        return restoreProtectedText(translated.join(""), protectedText) ?? result;
      });
      return { result: segments.every((segment) => segment !== undefined) ? segments.join("") : undefined, failed };
    }

    function localize(target: Target) {
      const source = read(target);
      const slot = target.attribute ?? "";
      const previous = changes.get(target.node)?.get(slot);
      if (previous?.result === source) {
        visibleFailure ||= previous.failed;
        return;
      }
      changes.get(target.node)?.delete(slot);
      if (!source?.trim()) return;

      const { result: visible, failed } = localizeText(source, !target.attribute);
      visibleFailure ||= failed;
      if (visible === undefined || visible === source) return;
      let entries = changes.get(target.node);
      if (!entries) changes.set(target.node, entries = new Map());
      entries.set(slot, { ...target, source, result: visible, failed });
      write(target, visible);
    }

    function scan() {
      for (const [node, entries] of changes) {
        if (!node.isConnected || !entries.size) changes.delete(node);
      }

      const targets: Target[] = [];
      const display = new WeakMap<Element, boolean>();
      const eligible = new WeakMap<Element, boolean>();
      function isDisplayed(element: Element): boolean {
        const previous = display.get(element);
        if (previous !== undefined) return previous;
        const parent = element.parentElement;
        const inClosedDetails = parent?.matches("details:not([open])") &&
          element !== Array.from(parent.children).find((child) => child.matches("summary"));
        const result = !inClosedDetails && (!parent || isDisplayed(parent)) &&
          getComputedStyle(element).display !== "none";
        display.set(element, result);
        return result;
      }

      function canTranslate(element: Element) {
        const previous = eligible.get(element);
        if (previous !== undefined) return previous;
        const visible = !element.closest(excluded) && isDisplayed(element);
        const visibility = visible ? getComputedStyle(element).visibility : "hidden";
        const result = visibility !== "hidden" && visibility !== "collapse";
        eligible.set(element, result);
        return result;
      }

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement;
        // An option without a value uses its text as the submitted value.
        if (node.nodeValue?.trim() && owner && !owner.closest("textarea, input, option:not([value])") && canTranslate(owner)) {
          targets.push({ node: node as Text });
        }
      }
      for (const node of document.body.querySelectorAll(attributeSelector)) {
        if (!canTranslate(node)) continue;
        for (const attribute of attributes) {
          if (node.hasAttribute(attribute)) targets.push({ node, attribute });
        }
      }
      visibleFailure = false;
      for (const target of targets) localize(target);
      setFailed(visibleFailure);
      drain();
    }

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...attributes, "translate", "contenteditable", "hidden", "open", "class", "style", "value"],
    });
    window.addEventListener("resize", schedule);
    scan();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      controller.abort();
      cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      for (const entries of changes.values()) {
        for (const entry of entries.values()) {
          if (read(entry) === entry.result) write(entry, entry.source);
        }
      }
    };
  }, [locale, pathname, retryID]);

  return failed ? (
    <div className={styles.notice} translate="no">
      <span role="status">{t("Một phần nội dung chưa dịch được. Đang hiển thị bản gốc.")}</span>
      <button type="button" onClick={() => setRetryID((current) => current + 1)}>{t("Thử dịch lại")}</button>
    </div>
  ) : null;
}
