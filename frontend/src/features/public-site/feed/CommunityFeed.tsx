"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Comments, Composer, Gallery } from "./FeedDialogs";
import FeedDiscovery from "./FeedDiscovery";
import { type Post, type Publisher, feedDate, feedPath, imagePath, loginPath, useFeedPages } from "./feedApi";
import styles from "./CommunityFeed.module.css";

type Selection = { type: "comments"; post: Post } | { type: "gallery"; post: Post; index: number } | { type: "compose" };

function PostBody({ source }: { source: string }) {
  const { locale, t } = useLocale();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [translation, setTranslation] = useState<{ text: string | null }>();
  const shouldTranslate = locale === "en" && Boolean(source.trim());

  useEffect(() => {
    if (!shouldTranslate || translation) return;
    const controller = new AbortController();
    async function translate() {
      try {
        const response = await fetch("/feed-translation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: source }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Translation failed");
        const result = await response.json();
        if (typeof result.text !== "string" || !result.text.trim()) throw new Error("Missing translation");
        if (!controller.signal.aborted) setTranslation({ text: result.text });
      } catch {
        if (!controller.signal.aborted) setTranslation({ text: null });
      }
    }
    void translate();
    return () => controller.abort();
  }, [source, shouldTranslate, translation]);

  const body = shouldTranslate ? translation?.text ?? source : source;
  const preview = body.split("\n").slice(0, 3).join("\n").slice(0, 240).trimEnd();
  const canExpand = preview.length < body.length;
  return <div className={styles.postText} translate="no">
    <p id={id} className={styles.body} lang={shouldTranslate && translation?.text ? "en" : "vi"}>{canExpand && !expanded ? preview + "…" : body}</p>
    {canExpand && <button className={styles.action} aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(!expanded)}>{t(expanded ? "Thu gọn" : "Xem thêm")}</button>}
    {shouldTranslate && !translation && <small className={styles.muted} role="status">{t("Đang dịch bài viết…")}</small>}
    {shouldTranslate && translation?.text === null &&
      <button className={styles.action} type="button" onClick={() => setTranslation(undefined)}>{t("Thử dịch lại")}</button>}
  </div>;
}

export default function CommunityFeed() {
  const { t } = useLocale();
  const { user, loading } = useAuth();
  const [following, setFollowing] = useState(false);
  const filters = (
    <nav className={styles.filters} aria-label={t("Lọc bảng tin")}>
      <button aria-pressed={!following} onClick={() => setFollowing(false)}>{t("Nổi bật")}</button>
      <button aria-pressed={following} onClick={() => setFollowing(true)}>{t("Đang theo dõi")}</button>
    </nav>
  );
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroInner}>
          <div className={styles.heroCopy}>
            <h1>{t("Bảng tin")}</h1>
            <p>{t("Theo dõi những câu chuyện và hoạt động mới từ các tổ chức trên Give-AID.")}</p>
          </div>
        </div>
      </header>
      <div className={styles.layout}>
        {loading ? <div className={styles.timeline}>{filters}<p className={styles.panel} role="status">{t("Đang tải…")}</p></div> :
          <Timeline key={`${user?.id ?? "guest"}:${following}`} userId={user?.id} following={following} filters={filters} onFeatured={() => setFollowing(false)} />}
        <FeedDiscovery />
      </div>
    </main>
  );
}

function Timeline({ userId, following, filters, onFeatured }: {
  userId?: string; following: boolean; filters: ReactNode; onFeatured: () => void;
}) {
  const { t, locale } = useLocale();
  const list = useFeedPages<Post>(following && !userId ? null : `${feedPath}?following=${following}`);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [publishers, setPublishers] = useState<Publisher[]>([]);
  const [publisherError, setPublisherError] = useState(false);
  const [publisherCheck, setPublisherCheck] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!userId || following) return;
    const controller = new AbortController();
    api<Publisher[]>("/api/organizations/workspaces/mine", { signal: controller.signal })
      .then((items) => setPublishers(items.filter((item) => item.roles?.some((role) => role === "OWNER" || role === "CAMPAIGN_MANAGER"))))
      .catch(() => { if (!controller.signal.aborted) setPublisherError(true); });
    return () => controller.abort();
  }, [userId, following, publisherCheck]);

  useEffect(() => {
    if (following && !userId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void list.load(1);
    };
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [following, list.load, userId]);

  async function like(post: Post) {
    const result = await api<Pick<Post, "liked" | "likeCount">>(`${feedPath}/${post.id}/like`, { method: post.liked ? "DELETE" : "PUT" });
    list.setItems((items) => items.map((item) => item.id === post.id ? { ...item, ...result } : item));
  }
  async function follow(post: Post) {
    const result = await api<Pick<Post, "following">>(`${feedPath}/following/${post.organizationId}`, { method: post.following ? "DELETE" : "PUT" });
    if (following && !result.following) {
      list.setItems((items) => items.filter((item) => item.organizationId !== post.organizationId));
      await list.load(1);
    } else {
      list.setItems((items) => items.map((item) => item.organizationId === post.organizationId ? { ...item, ...result } : item));
    }
  }
  async function interact(action: () => Promise<void>) {
    if (pending || list.loading) return;
    setPending(true);
    setError("");
    try { await action(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setPending(false); }
  }
  if (following && !userId) return <section className={styles.timeline}>
    {filters}
    <div className={styles.panel}>
      <p>{t("Đăng nhập để xem bài viết từ các tổ chức bạn theo dõi.")}</p>
      <Link className="ga-button ga-button-small" href={loginPath}>{t("Đăng nhập")}</Link>
    </div>
  </section>;

  return (
    <section className={styles.timeline} aria-label={t(following ? "Đang theo dõi" : "Nổi bật")}>
      <div className={styles.toolbar}>
        {filters}
        <div>
          {publishers.length > 0 && <button className="ga-button ga-button-small" disabled={pending || list.loading} onClick={() => setSelection({ type: "compose" })}>{t("Viết bài cho tổ chức")}</button>}
          <button className={styles.action} disabled={list.loading || pending} onClick={() => list.load(1)}><span aria-hidden="true">↻</span> {t("Làm mới")}</button>
        </div>
      </div>
      {publisherError && <button className={styles.action} onClick={() => {
        setPublisherError(false);
        setPublisherCheck(publisherCheck + 1);
      }}>{t("Kiểm tra lại quyền đăng bài")}</button>}
      {notice && <p className={styles.panel} role="status">{t(notice)}</p>}
      {(error || list.error) && <div className={styles.panel} role="alert">
        {t(error || list.error)}
        {list.error && <button className={styles.action} onClick={() => list.load(list.failedPage)} disabled={pending}>{t("Thử lại")}</button>}
      </div>}
      {!list.loading && !list.error && list.items.length === 0 && <div className={styles.panel}>
        <p>{t(following ? "Chưa có bài viết từ các tổ chức bạn theo dõi." : "Chưa có bài viết trên Bảng tin.")}</p>
        {following && <button className={styles.action} onClick={onFeatured}>{t("Xem bài nổi bật")}</button>}
      </div>}
      {list.items.map((post) => <article className={styles.post} key={post.id}>
        <div className={styles.postHeader}>
          <span className={styles.avatar} aria-hidden="true">{post.organizationName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
          <div className={styles.byline}>
            <h3 translate="no">{post.organizationName}</h3>
            <time dateTime={post.publishedAt}>{feedDate(post.publishedAt, locale)}</time>
          </div>
          {userId ? <button className={styles.action} aria-pressed={post.following} disabled={pending || list.loading} onClick={() => interact(() => follow(post))}>
            {t(post.following ? "Bỏ theo dõi" : "Theo dõi")}
          </button> : <Link className={styles.action} href={loginPath}>{t("Theo dõi")}</Link>}
        </div>
        <PostBody key={post.body} source={post.body} />
        {post.imageCount > 0 && <div className={styles.photos} data-count={post.imageCount}>
          {Array.from({ length: post.imageCount }, (_, index) =>
            <button type="button" key={index} aria-label={`${t("Xem ảnh")} ${index + 1}`} onClick={() => setSelection({ type: "gallery", post, index })}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagePath(post.id, index)} alt="" loading="lazy" />
            </button>)}
        </div>}
        <div className={styles.postActions}>
          {userId ? <button className={styles.action} aria-pressed={post.liked} disabled={pending || list.loading} onClick={() => interact(() => like(post))}>
            <span aria-hidden="true">{post.liked ? "♥" : "♡"}</span> {t("Thả tim")} · {post.likeCount}
          </button> : <Link className={styles.action} href={loginPath}><span aria-hidden="true">♡</span> {t("Thả tim")} · {post.likeCount}</Link>}
          <button className={styles.action} onClick={() => setSelection({ type: "comments", post })}><span className={styles.commentIcon} aria-hidden="true" />{t("Bình luận")} · {post.commentCount}</button>
        </div>
      </article>)}
      {list.loading && <p className={styles.panel} role="status">{t("Đang tải…")}</p>}
      {list.hasMore && !list.error && <button className={styles.more} disabled={list.loading || pending} onClick={() => list.load(list.page + 1)}>{t("Xem thêm bài viết")}</button>}
      {selection?.type === "gallery" && <Gallery post={selection.post} initialIndex={selection.index} close={() => setSelection(null)} />}
      {selection?.type === "comments" && <Comments post={selection.post} signedIn={Boolean(userId)} close={() => setSelection(null)}
        onComment={() => list.setItems((items) => items.map((post) => post.id === selection.post.id ? { ...post, commentCount: post.commentCount + 1 } : post))} />}
      {selection?.type === "compose" && <Composer publishers={publishers} close={() => setSelection(null)} onPublish={() => {
        setSelection(null);
        setNotice("Đã đăng bài trên Bảng tin.");
        void list.load(1);
      }} />}
    </section>
  );
}
