"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import type { CampaignLifecycle } from "../types/campaigns";
import styles from "./CampaignReadinessScreen.module.css";

type Controls = { version: string; canChange: boolean; startDate: string | null; lifecycle: CampaignLifecycle | null };
type Action = "POSTPONE" | "CANCEL" | "RESUME";

export default function CampaignLifecyclePanel({ campaignId, revision, reload }: {
  campaignId: string; revision: number; reload: () => void;
}) {
  const endpoint = `/api/campaigns/${campaignId}/lifecycle`;
  const [state, setState] = useState<Controls>();
  const [action, setAction] = useState<Action>("POSTPONE");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const movingDates = action === "RESUME" && !!date && date !== state?.startDate;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Controls>(endpoint, { signal: controller.signal }).then(setState)
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [endpoint, revision, retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state?.canChange || busy || (action === "CANCEL" && !confirmed)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(endpoint, { method: "POST", body: JSON.stringify({
        version: state.version, action, reason: reason.trim(), proposedStartDate: action === "CANCEL" ? null : date || null,
        participantsNotified: movingDates && confirmed,
      }) });
      setReason("");
      setDate("");
      setConfirmed(false);
      setAction("POSTPONE");
      setState(undefined);
      setMessage("Đã cập nhật trạng thái và đưa thông báo vào hàng đợi gửi.");
      reload();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Chưa cập nhật được trạng thái.");
      setRetry((value) => value + 1);
    } finally { setBusy(false); }
  }

  if (!state && !error && !message) return null;
  if (!state?.canChange && !state?.lifecycle && !error && !message) return null;
  const lifecycle = state?.lifecycle;
  return <section className={styles.panel} aria-labelledby="lifecycle-heading">
    <h2 id="lifecycle-heading">Hoãn hoặc hủy chiến dịch</h2>
    {lifecycle && <p>
      {lifecycle.status === "POSTPONED" ? "Đang tạm hoãn" : lifecycle.status === "CANCELLED" ? "Đã hủy" : "Đã mở lại"}
      {" · "}{lifecycle.reason}
    </p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {state?.canChange && <form className={styles.departments} onSubmit={submit}>
      <label>Thao tác <select value={action} onChange={(event) => {
        const choice = event.target.value as Action;
        setAction(choice);
        setConfirmed(false);
        setDate(choice === "RESUME" ? lifecycle?.proposedStartDate || state.startDate || "" : "");
      }}>
        <option value="POSTPONE">{lifecycle?.status === "POSTPONED" ? "Cập nhật thông báo hoãn" : "Tạm hoãn"}</option>
        {lifecycle?.status === "POSTPONED" && <option value="RESUME">Mở lại</option>}
        <option value="CANCEL">Hủy chiến dịch</option>
      </select></label>
      <label>Lý do công khai
        <textarea value={reason} minLength={5} maxLength={400} required onChange={(event) => setReason(event.target.value)} />
      </label>
      {action !== "CANCEL" && <label>{action === "POSTPONE" ? "Ngày bắt đầu dự kiến" : "Ngày bắt đầu khi mở lại"}
        <input type="date" value={date} onChange={(event) => { setDate(event.target.value); setConfirmed(false); }} />
      </label>}
      {action === "POSTPONE" && <p>Đăng ký và lịch giao đang có được giữ lại. Hoạt động tham gia tạm đóng cho đến khi mở lại.</p>}
      {movingDates && <>
        <p>Tiền và hiện vật đã ghi nhận được giữ lại. Người ủng hộ cần xác nhận lại giờ giao cho phần hiện vật chưa giao.</p>
        <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          Tôi đã xác nhận lại ngày tham gia với tình nguyện viên được xếp nhóm và thông báo cho người ủng hộ bị ảnh hưởng, nếu có.
        </label>
      </>}
      {action === "CANCEL" && <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Tôi xác nhận hủy chiến dịch. Lịch sử tham gia và ủng hộ được lưu để đối soát.
      </label>}
      <button type="submit" disabled={busy || (action === "CANCEL" && !confirmed)}>{busy ? "Đang lưu…" : "Lưu trạng thái"}</button>
    </form>}
  </section>;
}
