"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { feedbackCategories, feedbackStates, type Feedback } from "../types/feedback";

export default function PublicOrganizationFeedback({ id }: { id: string }) {
  const { user } = useAuth();
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PageResult<Feedback>>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const request = useRef<{ id: string; content: string }>(null);
  const path = `/api/organizations/${id}/feedback`;

  useEffect(() => {
    setResult(undefined);
    if (!user || !open) return;
    const controller = new AbortController();
    api<PageResult<Feedback>>(`${path}/mine?page=${page}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [user, open, path, revision, page]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const content = JSON.stringify(fields);
    if (request.current?.content !== content) request.current = { id: crypto.randomUUID(), content };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, { method: "POST", body: JSON.stringify({ ...fields, requestId: request.current.id }) });
      form.reset();
      request.current = null;
      setMessage("Tổ chức đã tiếp nhận phản hồi của bạn.");
      setPage(1);
      setRevision(value => value + 1);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <details className="panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Gửi phản hồi cho tổ chức")}</summary>
    {!user ? <Link href="/login">{t("Đăng nhập để gửi phản hồi")}</Link> : <>
      <form className="form" onSubmit={event => void send(event)}>
        <label>{t("Loại phản hồi")}<select name="category" required>{Object.entries(feedbackCategories).map(([value, name]) =>
          <option key={value} value={value}>{t(name)}</option>)}</select></label>
        <label>{t("Tiêu đề")}<input name="subject" required minLength={5} maxLength={150} /></label>
        <label>{t("Nội dung phản hồi")}<textarea name="description" required minLength={15} maxLength={2500} /></label>
        <button disabled={busy}>{t("Gửi phản hồi")}</button>
      </form>
      {error && <p role="alert" className="notice error">{t(error)}</p>}
      {message && <p role="status" className="notice success">{t(message)}</p>}
      <h2>{t("Phản hồi của tôi")}</h2>
      {open && !result && !error && <p role="status">{t("Đang tải phản hồi…")}</p>}
      {result?.items.length === 0 && <p>{t("Bạn chưa gửi phản hồi.")}</p>}
      {result?.items.map(item => <details key={item.id}>
        <summary>{item.subject} · {t(feedbackStates[item.state])}</summary>
        <p>{item.description}</p>
        {item.resolution && <p><strong>{t("Kết quả xử lý")}</strong> {item.resolution}</p>}
      </details>)}
      {result && result.totalCount > result.pageSize && <nav aria-label={t("Phân trang phản hồi")}>
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
        <button className="secondary" disabled={page * result.pageSize >= result.totalCount} onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
      </nav>}
    </>}
  </details>;
}
