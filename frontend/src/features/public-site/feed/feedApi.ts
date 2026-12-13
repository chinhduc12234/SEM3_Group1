import { api } from "@/shared/api/api";
import { useCallback, useEffect, useRef, useState } from "react";

export const feedPath = "/api/organizations/feed";
export const loginPath = "/login?returnTo=%2Fbang-tin";

export type Post = {
  id: string;
  organizationId: string;
  organizationName: string;
  body: string;
  publishedAt: string;
  imageCount: number;
  following: boolean;
  liked: boolean;
  likeCount: number;
  commentCount: number;
};

export type Comment = { id: string; authorName: string; body: string; createdAt: string };
export type Publisher = { id: string; legalName: string; roles?: string[] };
type Page<T> = { items: T[]; hasMore: boolean };

export function imagePath(postId: string, index: number) {
  return `${feedPath}/${postId}/image${index ? `/${index}` : ""}`;
}

export function feedDate(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
}

export function useFeedPages<T extends { id: string }>(path: string | null) {
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(path));
  const [error, setError] = useState("");
  const [failedPage, setFailedPage] = useState(1);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (next: number) => {
    if (!path || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const separator = path.includes("?") ? "&" : "?";
      const result = await api<Page<T>>(`${path}${separator}page=${next}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems((previous) => next === 1 ? result.items :
        [...new Map([...previous, ...result.items].map((item) => [item.id, item])).values()]);
      setPage(next);
      setHasMore(result.hasMore);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setFailedPage(next);
        setError((failure as Error).message);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [path]);

  useEffect(() => {
    void load(1);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  return { items, setItems, page, hasMore, loading, error, failedPage, load };
}
