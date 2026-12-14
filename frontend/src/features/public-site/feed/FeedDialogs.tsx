"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { type Comment, type Post, type Publisher, feedDate, feedPath, imagePath, loginPath, useFeedPages } from "./feedApi";
import styles from "./CommunityFeed.module.css";

export function FeedDialog({ title, children, close, wide = false, busy = false }: {
  title: string; children: ReactNode; close: () => void; wide?: boolean; busy?: boolean;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className={`${styles.dialog} ${wide ? styles.gallery : ""}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <div className={styles.dialogHeader}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className={styles.action} onClick={close} disabled={busy} aria-label={t("Đóng")}>×</button>
      </div>
      {children}
    </dialog>
  );
}

export function Gallery({ post, initialIndex, close }: { post: Post; initialIndex: number; close: () => void }) {
  const { t } = useLocale();
  const [index, setIndex] = useState(initialIndex);
  const move = (step: number) => setIndex((value) => (value + step + post.imageCount) % post.imageCount);
  return (
    <FeedDialog title={post.organizationName} close={close} wide>
      <div onKeyDown={(event) => {
        if (event.key === "ArrowLeft") move(-1);
        if (event.key === "ArrowRight") move(1);
      }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.fullImage} src={imagePath(post.id, index)} alt={`${t("Ảnh bài viết")} ${index + 1}`} />
        <div className={styles.galleryNav}>
          <button className={styles.action} disabled={post.imageCount < 2} onClick={() => move(-1)} aria-label={t("Ảnh trước")}>←</button>
          <span aria-live="polite">{index + 1} / {post.imageCount}</span>
          <button className={styles.action} disabled={post.imageCount < 2} onClick={() => move(1)} aria-label={t("Ảnh tiếp theo")}>→</button>
        </div>
      </div>
    </FeedDialog>
  );
}

export function Comments({ post, signedIn, close, onComment }: {
  post: Post; signedIn: boolean; close: () => void; onComment: () => void;
}) {
  const { t, locale } = useLocale();
  const path = `${feedPath}/${post.id}/comments`;
  const list = useFeedPages<Comment>(path);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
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
  }, [list.load]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || sending || list.loading) return;
    setSending(true);
    setError("");
    try {
      const comment = await api<Comment>(path, { method: "POST", body: JSON.stringify({ body: draft.trim() }) });
      setDraft("");
      list.setItems((items) => [comment, ...items]);
      onComment();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  }
  return (
    <FeedDialog title={t("Bình luận")} close={close} busy={sending}>
      <div className={styles.comments} aria-busy={list.loading}>
        {list.items.map((comment) => <article key={comment.id} className={styles.comment}>
          <strong translate="no">{comment.authorName}</strong>
          <time dateTime={comment.createdAt}>{feedDate(comment.createdAt, locale)}</time>
          <p>{comment.body}</p>
        </article>)}
        {list.loading && <p role="status">{t("Đang tải…")}</p>}
        {!list.loading && !list.error && !list.items.length && <p>{t("Chưa có bình luận.")}</p>}
        {list.error && <p role="alert">{t(list.error)} <button className={styles.action} disabled={sending} onClick={() => list.load(list.failedPage)}>{t("Thử lại")}</button></p>}
        {list.hasMore && !list.error && <button className={styles.action} disabled={list.loading || sending} onClick={() => list.load(list.page + 1)}>{t("Xem thêm bình luận")}</button>}
      </div>
      {signedIn ? <form className={styles.form} onSubmit={submit}>
        <label>{t("Viết bình luận")}
          <textarea required maxLength={600} rows={3} value={draft} disabled={sending} onChange={(event) => setDraft(event.target.value)} />
        </label>
        {error && <p role="alert">{t(error)}</p>}
        <button className="ga-button ga-button-small" disabled={sending || list.loading || !draft.trim()}>
          {t(sending ? "Đang gửi…" : "Gửi bình luận")}
        </button>
      </form> : <Link className="ga-button ga-button-small" href={loginPath}>{t("Đăng nhập để bình luận")}</Link>}
    </FeedDialog>
  );
}

export function Composer({ publishers, close, onPublish }: {
  publishers: Publisher[]; close: () => void; onPublish: () => void;
}) {
  const { t } = useLocale();
  const [sending, setSending] = useState(false);
  return <FeedDialog title={t("Đăng bài trên Bảng tin")} close={close} busy={sending}>
    <FeedPostForm publishers={publishers} chooseOrganization onPublish={onPublish} onSendingChange={setSending} />
  </FeedDialog>;
}

export function FeedPostForm({ publishers, chooseOrganization = false, onPublish, onSendingChange }: {
  publishers: Publisher[];
  chooseOrganization?: boolean;
  onPublish: () => void;
  onSendingChange?: (sending: boolean) => void;
}) {
  const { t, locale } = useLocale();
  const maxBodyLength = 3000;
  const [organization, setOrganization] = useState(publishers[0].id);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() || sending) return;
    const data = new FormData();
    data.set("body", body.trim());
    photos.forEach((photo) => data.append("images", photo));
    setSending(true);
    onSendingChange?.(true);
    setError("");
    try {
      await api(`/api/organizations/${organization}/workspace/feed`, { method: "POST", body: data });
      setBody("");
      setPhotos([]);
      onPublish();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
      onSendingChange?.(false);
    }
  }
  return (
    <form className={`${styles.form} ${styles.composer}`} onSubmit={submit} aria-busy={sending}>
      {chooseOrganization && <label>{t("Tổ chức")}
        <select value={organization} disabled={sending} onChange={(event) => setOrganization(event.target.value)}>
          {publishers.map((item) => <option key={item.id} value={item.id}>{item.legalName}</option>)}
        </select>
      </label>}
      <label>{t("Nội dung")}
        <textarea required maxLength={maxBodyLength} rows={5} value={body} disabled={sending}
          placeholder={t("Bạn muốn chia sẻ điều gì với cộng đồng?")} onChange={(event) => setBody(event.target.value)} />
      </label>
      <span className={styles.characterCount}>{body.length.toLocaleString(locale)} / {maxBodyLength.toLocaleString(locale)}</span>
      <label className={styles.photoPicker}>
        <input type="file" accept=".jpg,.jpeg,.png" multiple disabled={sending || photos.length >= 4} onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (!selected.length) return;
          if (selected.length + photos.length > 4 || selected.some((file) => file.size > 5 * 1024 * 1024 || !/\.(jpe?g|png)$/i.test(file.name))) {
            setError(t("Tối đa 4 ảnh JPG hoặc PNG, mỗi ảnh không quá 5 MB."));
            return;
          }
          setError("");
          setPhotos([...photos, ...selected]);
        }} />
        <span>{t("Thêm ảnh")}</span>
      </label>
      <small>{t("Tối đa 4 ảnh JPG hoặc PNG, mỗi ảnh không quá 5 MB.")}</small>
      {photos.length > 0 && <ul className={styles.files}>{photos.map((photo, index) => <li key={index}>
        <PhotoPreview photo={photo} />
        <span translate="no">{photo.name}</span>
        <button type="button" className={styles.action} disabled={sending}
          onClick={() => setPhotos(photos.filter((_, position) => position !== index))}>{t("Bỏ ảnh")}</button>
      </li>)}</ul>}
      {error && <p role="alert">{t(error)}</p>}
      <button type="submit" className="ga-button ga-button-small" disabled={sending || !body.trim()}>{t(sending ? "Đang đăng…" : "Đăng bài")}</button>
    </form>
  );
}

function PhotoPreview({ photo }: { photo: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const objectUrl = URL.createObjectURL(photo);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);
  return url && <img className={styles.composerPhoto} src={url} alt="" />;
}
