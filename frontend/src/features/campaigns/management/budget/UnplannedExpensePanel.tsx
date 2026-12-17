"use client";

import { toast } from "@/shared/ui/feedback";
import { useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import { formatBudgetAmount, type BudgetView } from "./budget";
import styles from "./CampaignDonationsTab.module.css";

export default function UnplannedExpensePanel({ endpoint, view, filter, disabled, onSave }: {
  endpoint: string; view: BudgetView; filter: string; disabled: boolean; onSave: (view: BudgetView) => void;
}) {
  const { t } = useLocale();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const estimated = view.totals?.estimated ?? 0;
  const expenses = view.unplannedExpenses ?? [];
  const extra = expenses.reduce((sum, row) => sum + row.amount, 0);
  const actual = extra + (view.plan?.expenses ?? []).reduce((sum, row) => sum + (row.actualAmount ?? 0), 0);
  const scale = Math.max(estimated, actual);
  const visible = expenses.filter((expense) => !filter || (expense.activityId ?? "unassigned") === filter);
  const activeCategories = view.categories.filter((category) => category.isActive !== false);
  const categoryNames = new Map(view.categories.map(({ id, name }) => [id, name]));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view.canRecordUnplanned || pending || disabled) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const request = { name: String(data.get("name") ?? "").trim(), category: data.get("category"),
      amount: Number(data.get("amount")), activityId: data.get("activityId") || null, reason: String(data.get("reason") ?? "").trim() };
    const key = JSON.stringify(request);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setPending(true);
    setError("");
    try {
      onSave(await api<BudgetView>(endpoint + "/unplanned-expenses", {
        method: "POST", body: JSON.stringify({ ...request, version: view.version, requestId: attempt.current.id }),
      }));
      attempt.current = undefined;
      form.reset();
      toast.success(t("Đã ghi khoản chi phát sinh."));
    } catch (failure) { setError((failure as Error).message); }
    finally { setPending(false); }
  }

  return <section className={styles.receiptSurface} aria-labelledby="actual-execution-summary">
    <h3 id="actual-execution-summary">{t("Đối chiếu chi phí")}</h3>
    <div className={styles.operationMetrics}>
      <div className={styles.operationMetricsList}><span>{t("Dự toán")}</span><strong>{formatBudgetAmount(estimated)}</strong></div>
      <ProgressTrack limit={scale} segments={[{ value: estimated, tone: "neutral" }]} label={t("Dự toán")} />
      <div className={styles.operationMetricsList}><span>{t("Tổng chi thực tế")}</span><strong>{formatBudgetAmount(actual)}</strong></div>
      <ProgressTrack limit={scale} segments={[{ value: actual, tone: actual > estimated ? "warning" : "positive" }]} label={t("Tổng chi thực tế")} />
      <StatusPill tone={actual > estimated ? "warning" : "neutral"}>
        {t("Chênh lệch so với dự toán")} · {formatBudgetAmount(actual - estimated)}
      </StatusPill>
    </div>
    <h4>{t("Khoản chi phát sinh")}</h4>
    {error && <p role="alert">{t(error)}</p>}
    {view.canRecordUnplanned && !activeCategories.length && <p>{t("Chưa có nhóm chi phí đang sử dụng.")}</p>}
    {view.canRecordUnplanned && activeCategories.length > 0 && <details>
      <summary>{t("Thêm khoản chi phát sinh")}</summary>
      <form className={styles.filters} onSubmit={save}>
        <label>{t("Tên khoản chi")}<input name="name" maxLength={200} required /></label>
        <label>{t("Hạng mục")}<select name="category" required defaultValue="">
          <option value="" disabled>{t("Chọn hạng mục")}</option>
          {activeCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>
        <label>{t("Số tiền đã chi (VND)")}<input name="amount" type="number" min={1} max={1_000_000_000_000_000} step={1} required /></label>
        <label>{t("Hoạt động")}<select name="activityId" defaultValue="">
          <option value="">{t("Không gắn hoạt động")}</option>
          {view.activities.map((activity) => <option key={activity.id} value={activity.id}>{[activity.date, activity.title].filter(Boolean).join(" · ")}</option>)}
        </select></label>
        <label>{t("Lý do phát sinh")}<textarea name="reason" minLength={5} maxLength={500} required
          placeholder={t("Ví dụ: thuê xe bổ sung để vận chuyển hiện vật.")} /></label>
        <button type="submit" className="primary" disabled={pending || disabled}>{t("Ghi khoản chi")}</button>
      </form>
    </details>}
    {visible.length ? <ul>{visible.map((row) => <li key={row.id}>
      <strong>{row.name} · {formatBudgetAmount(row.amount)}</strong>
      <p>{categoryNames.get(row.category) ?? row.category} · {view.activities.find((activity) => activity.id === row.activityId)?.title
        ?? t("Không gắn hoạt động")} · {row.reason}</p>
    </li>)}</ul> : <p>{t("Chưa có khoản chi phát sinh.")}</p>}
  </section>;
}
