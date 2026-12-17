"use client";

import { toast } from "@/shared/ui/feedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import TeamEvidence from "./TeamEvidence";
import styles from "./CampaignTeamExecutionScreen.module.css";
import flow from "./components/ManagementFlow.module.css";

type Expense = { id: string; teamName: string; activityTitle: string; purpose: string; amount: number;
  status: "PENDING" | "ACKNOWLEDGED" | "REJECTED"; reviewNote: string | null; evidenceType: string };
type View = { version: string; canSubmit: boolean; canReview: boolean; items: Expense[] };

export default function TeamExpensePanel({ campaignId, teamId, activityId, onChange, collapsible }: {
  campaignId: string; teamId?: string; activityId?: string; onChange?: () => void; collapsible?: boolean;
}) {
  const { locale, t } = useLocale();
  const path = `/api/campaigns/${campaignId}/team-expenses`;
  const query = teamId && activityId ? "?" + new URLSearchParams({ teamId, activityId }) : "";
  const [view, setView] = useState<View>();
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState<string>();
  const attempt = useRef<{ id: string; key: string; file: File }>(undefined);
  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency: "VND" });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<View>(path + query, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setView(data); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, query, revision]);

  async function send(url: string, body: FormData | string, message: string) {
    if (busy || loading) return false;
    setBusy(true);
    setError("");
    try {
      await api(url, { method: "POST", body });
      toast.success(t(message));
      onChange?.();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      setLoading(true); setBusy(false);
      setRevision((value) => value + 1);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view?.canSubmit || !teamId || !activityId) return;
    const body = new FormData(event.currentTarget);
    const file = body.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      setError("Chọn tệp minh chứng tối đa 5 MB."); return;
    }
    const key = JSON.stringify([body.get("purpose"), body.get("amount")]);
    if (attempt.current?.key !== key || attempt.current.file !== file)
      attempt.current = { key, id: crypto.randomUUID(), file };
    body.set("requestId", attempt.current.id);
    body.set("version", view.version);
    if (await send(`${path}/teams/${teamId}/activities/${activityId}`, body, "Đã gửi khai báo chi phí phát sinh.")) {
      attempt.current = undefined;
      setOpen(false);
    }
  }

  async function decide(id: string, accept: boolean, note?: string) {
    if (!view?.canReview) return;
    if (await send(`${path}/${id}/decision`, JSON.stringify({ version: view.version, accept, note }), "Đã lưu kết quả kiểm tra chi phí."))
      setRejecting(undefined);
  }

  const content = <section className={styles.expenses} aria-label={t("Khai báo chi phí của đội")}>
    <header className={styles.line}><h4>{t("Khai báo chi phí của đội")}</h4>
      {view?.canSubmit && <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(open ? "Đóng biểu mẫu" : "Khai báo phát sinh")}
      </button>}
    </header>
    {error && <p className="notice error" role="alert">{t(error)} <button type="button" className="quiet" disabled={loading}
      onClick={() => { setError(""); setRevision((value) => value + 1); }}>{t("Tải lại")}</button></p>}
    {loading && !view && <p role="status">{t("Đang tải khai báo chi phí…")}</p>}
    {view && <p>{t("Khai báo gửi người phụ trách kiểm tra trước khi ghi chi thực tế.")}</p>}
    {open && view?.canSubmit && <form className={styles.form} onSubmit={submit}>
      <label>{t("Số tiền phát sinh (VND)")}<input name="amount" type="number" min="1" max="1000000000000" step="1" inputMode="numeric" required /></label>
      <label>{t("Công việc cần chi và lý do")}<textarea rows={3} name="purpose" minLength={5} maxLength={1000} required /></label>
      <label>{t("Minh chứng chi phí")}<small>{t("Ưu tiên ảnh hóa đơn. Hỗ trợ JPG, PNG và PDF, tối đa 5 MB.")}</small>
        <input name="file" type="file" accept="image/jpeg,image/png,application/pdf" required /></label>
      <button className="primary" type="submit" disabled={busy || loading}>{t("Gửi khai báo chi phí")}</button>
    </form>}
    {view?.items.length === 0 && <p>{t("Chưa có khai báo phát sinh.")}</p>}
    <ul className={styles.entries}>{view?.items.map((item) => <li key={item.id} className={styles.entry}>
      <div className={styles.line}><strong>{formatter.format(item.amount)}</strong>
        <StatusPill tone={item.status === "PENDING" ? "warning" : item.status === "REJECTED" ? "danger" : "positive"}>
          {t(item.status === "PENDING" ? "Chờ kiểm tra" : item.status === "REJECTED" ? "Đã từ chối" : "Đã xác nhận")}
        </StatusPill></div>
      {!teamId && <p>{item.teamName} · {item.activityTitle}</p>}
      <p>{item.purpose}</p>
      {item.reviewNote && <p>{item.reviewNote}</p>}
      <TeamEvidence path={`${path}/${item.id}/evidence`} image={item.evidenceType.startsWith("image/")} />
      {view.canReview && item.status === "PENDING" && <div className={styles.actions}>
        <button className="primary" type="button" disabled={busy || loading} onClick={() => void decide(item.id, true)}>{t("Xác nhận khai báo")}</button>
        <button className="secondary" type="button" disabled={busy || loading} aria-expanded={rejecting === item.id}
          onClick={() => setRejecting(rejecting === item.id ? undefined : item.id)}>{t("Từ chối")}</button>
      </div>}
      {view.canReview && rejecting === item.id && item.status === "PENDING" && <form className={styles.form} onSubmit={(event) => {
        event.preventDefault();
        const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
        if (note) void decide(item.id, false, note);
      }}><label>{t("Lý do từ chối")}<textarea name="note" required rows={2} maxLength={1000} /></label>
        <button className="primary" type="submit" disabled={busy || loading}>{t("Xác nhận từ chối")}</button></form>}
    </li>)}</ul>
  </section>;
  const pending = view?.items.filter((item) => item.status === "PENDING").length;
  return collapsible ? <details className={flow.disclosure}>
    <summary>{t("Xử lý đề nghị chi của đội")}{pending !== undefined && <> · {pending} {t("chờ kiểm tra")}</>}</summary>
    <div>{content}</div>
  </details> : content;
}
