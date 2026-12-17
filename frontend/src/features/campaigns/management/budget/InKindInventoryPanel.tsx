"use client";

import { toast } from "@/shared/ui/feedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack } from "@/shared/ui/StatusVisuals";
import css from "./CampaignDonationsTab.module.css";

type Target = { budgetItemId: string; name: string; unit: string; reservedQuantity: number; receivedQuantity: number;
  handedOverQuantity: number; remainingQuantity: number };
type Handover = { id: string; activityId: string; activityTitle: string; budgetItemId: string;
  quantity: number; note: string; recordedAt: string };
type Inventory = { targets: Target[]; handovers: Handover[]; page: number; totalHandovers: number; canRecord: boolean };
type Activity = { id: string; title: string; date?: string | null; cancelled?: boolean };

export default function InKindInventoryPanel({ campaignId, activityId, activities = [], refresh = 0, readOnly = false }: {
  campaignId: string; activityId?: string; activities?: Activity[]; refresh?: number; readOnly?: boolean;
}) {
  const { locale, t } = useLocale();
  const endpoint = `/api/donations/campaigns/${campaignId}/in-kind`;
  const [inventory, setInventory] = useState<Inventory>();
  const [selection, setSelection] = useState("");
  const [targetId, setTargetId] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const selected = activityId ?? selection;
  const stocked = (inventory?.targets ?? []).filter((item) => item.remainingQuantity > 0);
  const target = stocked.find((item) => item.budgetItemId === targetId) ?? stocked[0];
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const clock = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const selectable = activities.filter((activity) => !activity.cancelled);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), ...(selected && { activityId: selected }) });
    setLoading(true);
    api<Inventory>(endpoint + "/inventory?" + query, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setInventory(data); })
      .catch((failure: Error) => { if (!controller.signal.aborted) { setInventory(undefined); setError(failure.message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, selected, page, refresh, revision]);

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || !inventory?.canRecord || !target || !selected || pending || loading) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = { activityId: selected, budgetItemId: target.budgetItemId,
      quantity: Number(values.get("quantity")), note: String(values.get("note") ?? "").trim() };
    const key = JSON.stringify(body);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setPending(true);
    setError("");
    try {
      await api(endpoint + "/handovers", { method: "POST", body: JSON.stringify({ ...body, requestId: attempt.current.id }) });
      form.reset();
      attempt.current = undefined;
      setPage(1);
      toast.success(t("Đã ghi bàn giao hiện vật."));
    } catch (failure) { setError((failure as Error).message); }
    finally { setRevision((value) => value + 1); setPending(false); }
  }

  return <section className={css.receiptSurface} aria-label={t("Đối chiếu hiện vật")}>
    <h4>{t("Đối chiếu hiện vật")}</h4>
    {error && <p role="alert">{t(error)} <button type="button" onClick={() => {
      setError(""); setRevision((value) => value + 1);
    }}>{t("Tải lại")}</button></p>}
    {loading && <p role="status">{t("Đang tải đối chiếu hiện vật…")}</p>}
    {!!inventory?.targets.length && <div className={css.tableWrap}><table className={css.table}>
      <thead><tr><th>{t("Hiện vật")}</th><th>{t("Đã hẹn giao")}</th><th>{t("Thực nhận")}</th>
        <th>{t("Đã bàn giao")}</th><th>{t("Còn trong kho")}</th><th>{t("Tiến độ bàn giao")}</th></tr></thead>
      <tbody>{inventory.targets.map((row) => <tr key={row.budgetItemId}>
        <th scope="row">{row.name} · {row.unit}</th>
        <td>{number.format(row.reservedQuantity)}</td><td>{number.format(row.receivedQuantity)}</td>
        <td>{number.format(row.handedOverQuantity)}</td><td>{number.format(row.remainingQuantity)}</td>
        <td><div className={css.stockTrack}><ProgressTrack limit={row.receivedQuantity} segments={[{ value: row.handedOverQuantity, tone: "positive" }]}
          label={t("Đã bàn giao") + " " + number.format(row.handedOverQuantity) + " / " + number.format(row.receivedQuantity) + " " + row.unit} /></div></td>
      </tr>)}</tbody>
    </table></div>}
    {inventory && !inventory.targets.length && <p>{t("Chưa có hiện vật để đối chiếu.")}</p>}
    {!activityId && !!activities.length && <label>{t("Hoạt động bàn giao")}
      <select value={selection} disabled={pending} onChange={(event) => {
        setSelection(event.target.value); setPage(1); setError("");
      }}>
        <option value="">{t("Tất cả hoạt động")}</option>
        {activities.map((activity) => <option key={activity.id} value={activity.id}>{[activity.date, activity.title].filter(Boolean).join(" · ")}</option>)}
      </select>
    </label>}
    {!activityId && inventory && !selected && !!selectable.length &&
      <p>{t("Chọn hoạt động để xem lịch sử hoặc ghi nhận bàn giao.")}</p>}
    {!readOnly && inventory?.canRecord && selected && target && (activityId || selectable.some((row) => row.id === selected)) &&
      <form className={css.filters} onSubmit={record}>
        <label>{t("Hạng mục")}<select value={target.budgetItemId} disabled={pending || loading} onChange={(event) => setTargetId(event.target.value)}>
          {stocked.map((row) => <option key={row.budgetItemId} value={row.budgetItemId}>
            {row.name} · {number.format(row.remainingQuantity)} {row.unit}
          </option>)}
        </select></label>
        <label>{t("Số lượng bàn giao")} · {target.unit}<input name="quantity" type="number" min="0.01" step="0.01" max={target.remainingQuantity} required /></label>
        <label>{t("Ghi chú bàn giao")}<input name="note" maxLength={500} /></label>
        <button type="submit" className="primary" disabled={pending || loading}>{t("Ghi nhận bàn giao")}</button>
      </form>}
    <h4>{t("Lịch sử bàn giao")}</h4>
    {inventory?.handovers.length ? <ul>{inventory.handovers.map((row) => {
      const item = inventory.targets.find((target) => target.budgetItemId === row.budgetItemId);
      return <li key={row.id}>
        <strong>{row.activityTitle} · {number.format(row.quantity)} {item?.unit} {item?.name}</strong>
        <p><time dateTime={row.recordedAt}>{clock.format(new Date(row.recordedAt))}</time>{row.note && " · " + row.note}</p>
        <small>{t("Mã bàn giao")} <code>{row.id}</code></small>
      </li>;
    })}</ul> : inventory && <p>{t("Chưa ghi nhận bàn giao.")}</p>}
    {inventory && (page > 1 || inventory.handovers.length + (page - 1) * 20 < inventory.totalHandovers) &&
      <div className={css.rowActions}>
        <button className="secondary" type="button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
        <button className="secondary" type="button" disabled={loading || page * 20 >= inventory.totalHandovers} onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
      </div>}
  </section>;
}
