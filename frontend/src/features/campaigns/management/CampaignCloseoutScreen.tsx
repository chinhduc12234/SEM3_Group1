"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProcessSteps, ProgressTrack, Stat, StatGrid, StatusPill } from "@/shared/ui/StatusVisuals";
import { formatBudgetAmount } from "./budget/budget";
import base from "./CampaignReadinessScreen.module.css";
import styles from "./CampaignExecutionScreen.module.css";
import closeout from "./CampaignCloseoutScreen.module.css";
import { ConfirmManagementAction, ManagementHeader } from "./components/ManagementFlow";

type Status = "IN_PROGRESS" | "SUMMARIZING" | "PENDING_REVIEW" | "CLOSED";
type Facts = { completedActivities: number; cancelledActivities: number; staffAttendances: number;
  volunteerAttendances: number; photoReports: number; plannedExpenses: number; actualExpenses: number; unplannedExpenses: number;
  donations: { confirmedSandboxAmount: number; pendingMoneyCount: number; openAppointmentCount: number;
    items: { budgetItemId: string; name: string; unit: string; receivedQuantity: number; handedOverQuantity: number; remainingQuantity: number }[] } };
type Submission = { id: string; submittedAt: string; publicNote: string; inventoryNote: string | null; facts: Facts };
type View = { organizationId: string; title: string; version: string; status: Status; canManage: boolean; canDecide: boolean;
  blockers: string[]; facts: Facts; submission: Submission | null; history: { action: string; at: string; note: string }[] };

const statusLabels = { IN_PROGRESS: "Đang diễn ra", SUMMARIZING: "Đang tổng kết",
  PENDING_REVIEW: "Chờ duyệt tổng kết", CLOSED: "Đã kết thúc" };
const statusTones = { IN_PROGRESS: "info", SUMMARIZING: "info", PENDING_REVIEW: "warning", CLOSED: "positive" } as const;
const actions: Record<string, string> = { CLOSEOUT_BEGAN: "Mở tổng kết", CLOSEOUT_SUBMITTED: "Đã gửi tổng kết",
  CLOSEOUT_RETURNED: "Owner trả lại", CLOSEOUT_APPROVED: "Owner duyệt và đóng chương trình" };
const financeBlocker = (value: string) => value.startsWith("Hãy ghi chi") || value.startsWith("Còn giao dịch") || value.startsWith("Còn lịch giao") || value.startsWith("Còn khai báo chi phí");
const stageIndex: Record<Status, number> = { IN_PROGRESS: 0, SUMMARIZING: 1, PENDING_REVIEW: 2, CLOSED: 3 };

export default function CampaignCloseoutScreen() {
  const { id, campaignId } = useParams<{ id: string; campaignId: string }>();
  const { t, locale } = useLocale();
  const path = `/api/campaigns/${campaignId}/execution/summary`;
  const workspace = `/organizations/${id}/manage`;
  const execution = `${workspace}/campaigns/${campaignId}/team-execution`;
  const [view, setView] = useState<View>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{ publicNote: string; inventoryNote: string }>();
  const [feedback, setFeedback] = useState("");
  const clock = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<View>(path, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.organizationId !== id) throw new Error("Hồ sơ không thuộc tổ chức này.");
      setView(result);
      setDraft((current) => current ?? { publicNote: result.submission?.publicNote ?? "", inventoryNote: result.submission?.inventoryNote ?? "" });
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, path, revision]);

  async function send(action: "begin" | "submit" | "decision", data: object, message: string) {
    if (!view || loading || busy) return;
    setBusy(true);
    setError("");
    try {
      setView(await api<View>(path + "/" + action, { method: "POST", body: JSON.stringify({ version: view.version, ...data }) }));
      toast.success(t(message));
      setReturning(false);
      setFeedback("");
    } catch (failure) {
      setError((failure as Error).message);
      setRevision((value) => value + 1);
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft && view?.canManage) void send("submit", draft, "Đã gửi tổng kết cho Owner.");
  }

  function decide(approve: boolean) {
    if (!view?.submission || !view.canDecide) return;
    void send("decision", { submissionId: view.submission.id, approve, note: feedback },
      approve ? "Đã duyệt tổng kết và đóng chương trình." : "Đã trả lại tổng kết.");
  }

  const facts = view?.facts;
  const hasRemaining = facts?.donations.items.some((item) => item.remainingQuantity > 0);
  const hasOpenActivities = view?.blockers.includes("Hãy hoàn thành hoặc hủy các hoạt động còn mở.");
  const actualsIncomplete = view?.blockers.some((item) => item.startsWith("Hãy ghi chi")) ?? false;
  const nextHelp = view?.status === "CLOSED" ? "Bản tổng kết đã duyệt và có thể xem trên trang công khai."
    : view?.status === "PENDING_REVIEW" ? view.canDecide
      ? "Kiểm tra số liệu và nội dung công khai trước khi duyệt hoặc trả lại."
      : "Bản tổng kết đã được gửi. Owner sẽ duyệt hoặc yêu cầu bổ sung."
    : view?.status === "SUMMARIZING" ? view.canManage
      ? "Đối chiếu số liệu, xử lý các mục còn thiếu và gửi bản tổng kết cho Owner."
      : "Quản lý chiến dịch đang chuẩn bị bản tổng kết."
    : hasOpenActivities ? "Hoàn thành hoặc hủy các hoạt động còn mở để bắt đầu tổng kết."
      : view?.canManage ? "Có thể mở tổng kết để đối chiếu số liệu và chuẩn bị báo cáo."
      : "Quản lý chiến dịch được phân công sẽ mở tổng kết.";
  const expenseLimit = Math.max(facts?.plannedExpenses ?? 0, facts?.actualExpenses ?? 0);
  const expenseDelta = (facts?.actualExpenses ?? 0) - (facts?.plannedExpenses ?? 0);
  const costRows = [
    { label: "Dự toán", amount: facts?.plannedExpenses ?? 0, tone: "info" },
    { label: actualsIncomplete ? "Chi thực tế đã ghi" : "Tổng chi thực tế", amount: facts?.actualExpenses ?? 0,
      tone: expenseDelta > 0 ? "warning" : actualsIncomplete ? "info" : "positive" },
  ] as const;
  const publicNoteHelp = "Nội dung sẽ hiển thị trên trang công khai sau khi Owner duyệt.";
  const inventoryNoteHelp = "Nội dung nội bộ. Ghi nơi lưu hoặc cách bàn giao số hiện vật còn lại.";

  return <div className={base.dashboard} aria-busy={busy || loading}>
    <ManagementHeader title={view?.title ?? t("Tổng kết chương trình")} description={t("Tổng kết chương trình")}
      back={{ href: execution, label: t("Tiến độ hoạt động") }}
      context={view && <StatusPill tone={statusTones[view.status]}>{t(statusLabels[view.status])}</StatusPill>}>
      <button type="button" className="secondary" disabled={busy || loading}
        onClick={() => { setError(""); setLoading(true); setRevision((value) => value + 1); }}>{t("Tải lại")}</button>
    </ManagementHeader>
    {error && <p role="alert" className="notice error">{t(error)}</p>}
    {loading && <p role="status">{t("Đang tải tổng kết…")}</p>}
    {view && facts && <>
      <section className={base.nextAction} data-state={hasOpenActivities ? "blocked" : view.status === "PENDING_REVIEW" ? "waiting" : "ready"}>
        <div><h2>{t(view.status === "CLOSED" ? "Kết quả đã công bố" : "Bước tiếp theo")}</h2><p>{t(nextHelp)}</p></div>
        {view.canManage && view.status === "IN_PROGRESS" && (hasOpenActivities ?
          <Link className={closeout.actionLink} href={execution}>{t("Xem lịch hoạt động")}</Link> :
          <button type="button" className="primary" disabled={busy || loading}
            onClick={() => void send("begin", {}, "Đã mở tổng kết.")}>{t("Mở tổng kết")}</button>)}
        {view.status === "SUMMARIZING" && view.canManage && <Link className={closeout.actionLink} href="#closeout-draft">
          {t("Điền bản tổng kết")}</Link>}
        {view.canDecide && view.submission && <Link className={closeout.actionLink} href="#closeout-submission">
          {t("Xem bản tổng kết đã gửi")}</Link>}
        {view.status === "CLOSED" && <Link className={closeout.actionLink} href={`/chien-dich/${campaignId}#ket-qua`}>
          {t("Xem kết quả công khai")}</Link>}
        <div className={base.nextSteps}>
          <ProcessSteps labels={[t("Chốt hoạt động"), t("Lập tổng kết"), t("Owner duyệt"), t("Công bố kết quả")]}
            current={stageIndex[view.status]} finished={view.status === "CLOSED"} />
        </div>
      </section>
      {!!view.blockers.length && <section className={`${base.panel} ${closeout.blockers}`} aria-labelledby="closeout-blockers">
        <div className={base.metricHeading}><h2 id="closeout-blockers">{t("Việc cần xử lý trước khi gửi")}</h2>
          <StatusPill tone="danger">{view.blockers.length} {t("mục còn thiếu")}</StatusPill></div>
        <ul className={closeout.blockerList}>{view.blockers.map((item) => <li key={item}>
          <span>{t(item)}</span><Link href={financeBlocker(item)
            ? `${workspace}/campaigns/${campaignId}?tab=budget` : execution}>
            {t(financeBlocker(item) ? "Xem ngân sách" : "Xem tiến độ hoạt động")}</Link>
        </li>)}</ul>
      </section>}
      <section className={base.panel} aria-labelledby="closeout-operation-results">
        <h2 id="closeout-operation-results">{t("Kết quả thực hiện")}</h2>
        <StatGrid label={t("Kết quả thực hiện")}>
          <Stat label={t("Hoạt động hoàn thành")} value={facts.completedActivities} tone="positive" />
          <Stat label={t("Hoạt động đã hủy")} value={facts.cancelledActivities} />
          <Stat label={t("Lượt nhân sự có mặt")} value={facts.staffAttendances} />
          <Stat label={t("Lượt tình nguyện viên có mặt")} value={facts.volunteerAttendances} />
          <Stat label={t("Báo cáo ảnh")} value={facts.photoReports} />
        </StatGrid>
      </section>
      <section className={base.panel} aria-labelledby="closeout-reconciliation">
        <h2 id="closeout-reconciliation">{t("Đối chiếu thu chi và hiện vật")}</h2>
        <div className={closeout.reconciliation}>
          <section className={closeout.metricCard} aria-labelledby="closeout-costs">
            <div className={base.metricHeading}><h3 id="closeout-costs">{t("Đối chiếu chi phí")}</h3>
              {expenseLimit > 0 && !actualsIncomplete && <StatusPill tone={expenseDelta > 0 ? "warning" : "neutral"}>
                {t(expenseDelta > 0 ? "Vượt dự toán" : expenseDelta < 0 ? "Còn so với dự toán" : "Bằng dự toán")}
                {expenseDelta !== 0 && " " + formatBudgetAmount(Math.abs(expenseDelta))}
              </StatusPill>}
            </div>
            <dl className={closeout.costs}>
              {costRows.map((item) =>
                <div key={item.label}><dt>{t(item.label)}</dt><dd>{formatBudgetAmount(item.amount)}</dd>
                  <dd className={closeout.costTrack}><ProgressTrack limit={expenseLimit} segments={[{ value: item.amount, tone: item.tone }]}
                    label={`${t(item.label)} ${formatBudgetAmount(item.amount)}`} /></dd>
                </div>)}
            </dl>
            <dl className={closeout.stockNumbers}>
              <div><dt>{t("Khoản chi phát sinh")}</dt><dd>{formatBudgetAmount(facts.unplannedExpenses)}</dd></div>
              <div><dt>{t("Ủng hộ tiền đã xác nhận qua luồng nội bộ")}</dt><dd>{formatBudgetAmount(facts.donations.confirmedSandboxAmount)}</dd></div>
            </dl>
          </section>
          <section className={closeout.metricCard} aria-labelledby="closeout-stock">
            <h3 id="closeout-stock">{t("Bàn giao hiện vật")}</h3>
            {facts.donations.items.length ? <ul className={closeout.stockList}>{facts.donations.items.map((item) =>
              <li key={item.budgetItemId}><div className={base.metricHeading}><strong>{item.name}</strong>
                <span>{item.unit}</span></div>
                {item.receivedQuantity > 0 && <ProgressTrack limit={item.receivedQuantity}
                  segments={[{ value: item.handedOverQuantity, tone: "positive" }]}
                  label={`${t("Đã bàn giao")} ${number.format(item.handedOverQuantity)} / ${number.format(item.receivedQuantity)} ${item.unit}`} />}
                <dl className={closeout.stockNumbers}>
                  <div><dt>{t("Thực nhận")}</dt><dd>{number.format(item.receivedQuantity)}</dd></div>
                  <div><dt>{t("Đã bàn giao")}</dt><dd>{number.format(item.handedOverQuantity)}</dd></div>
                  <div><dt>{t("Còn trong kho")}</dt><dd>{number.format(item.remainingQuantity)}</dd></div>
                </dl>
              </li>)}</ul> : <p>{t("Chưa có hạng mục hiện vật để đối chiếu.")}</p>}
          </section>
        </div>
      </section>
      {(view.status === "PENDING_REVIEW" || view.status === "CLOSED") && view.submission &&
        <section className={`${base.panel} ${closeout.anchor}`} id="closeout-submission" aria-labelledby="closeout-submission-heading">
          <div className={base.metricHeading}><h2 id="closeout-submission-heading">{t("Bản tổng kết đã gửi")}</h2>
            <time dateTime={view.submission.submittedAt}>{clock.format(new Date(view.submission.submittedAt))}</time></div>
          <div className={closeout.submissionNotes}>
            <article><h3>{t("Kết quả công khai")}</h3><p className={styles.result}>{view.submission.publicNote}</p></article>
            {view.submission.inventoryNote && <article><h3>{t("Phương án xử lý hiện vật còn lại")}</h3>
              <p className={styles.result}>{view.submission.inventoryNote}</p></article>}
          </div>
          {view.canDecide && <div className={base.actions}>
            <ConfirmManagementAction label={t("Duyệt và đóng chương trình")} disabled={loading || busy}
              description={t("Kết quả sẽ được công bố. Chương trình sẽ khóa cập nhật hoạt động, ngân sách và hiện vật.")}
              confirmLabel={t("Xác nhận đóng chương trình")} onConfirm={() => decide(true)} />
            <button type="button" className="secondary" disabled={loading || busy}
              onClick={() => setReturning(!returning)} aria-expanded={returning}>{t("Trả lại để bổ sung")}</button>
          </div>}
          {view.canDecide && returning && <form className={styles.editor} onSubmit={(event) => { event.preventDefault(); decide(false); }}>
            <label>{t("Lý do trả lại")} <span className={closeout.required}>{t("Bắt buộc")}</span>
              <textarea minLength={5} maxLength={1000} required value={feedback}
                placeholder={t("Ví dụ: Bổ sung số lượt người nhận hỗ trợ.")} onChange={(event) => setFeedback(event.target.value)} /></label>
            <button type="submit" className="secondary" disabled={busy || loading || feedback.trim().length < 5}>{t("Xác nhận trả lại")}</button>
          </form>}
        </section>}
      {view.status === "SUMMARIZING" && view.canManage && draft && <section className={`${base.panel} ${closeout.anchor}`} id="closeout-draft">
        <h2>{t("Chuẩn bị bản tổng kết")}</h2>
        <form className={styles.editor} onSubmit={submit}>
          <div className={closeout.field}>
            <div className={base.metricHeading}><label htmlFor="closeout-public-note">{t("Kết quả công khai")}</label>
              <span className={closeout.required}>{t("Bắt buộc")}</span></div>
            <p id="closeout-public-help">{t(publicNoteHelp)}</p>
            <textarea id="closeout-public-note" aria-describedby="closeout-public-help" required minLength={5} maxLength={2000}
              value={draft.publicNote} placeholder={t("Ví dụ: Đã bàn giao 50 bộ dụng cụ học tập cho học sinh.")}
              onChange={(event) => setDraft({ ...draft, publicNote: event.target.value })} />
          </div>
          {hasRemaining && <div className={closeout.field}>
            <div className={base.metricHeading}><label htmlFor="closeout-inventory-note">{t("Phương án xử lý hiện vật còn lại")}</label>
              <span className={closeout.required}>{t("Bắt buộc")}</span></div>
            <p id="closeout-inventory-help">{t(inventoryNoteHelp)}</p>
            <textarea id="closeout-inventory-note" aria-describedby="closeout-inventory-help" required maxLength={1000} value={draft.inventoryNote}
              placeholder={t("Ví dụ: Giữ 5 thùng tại kho để bàn giao cho đợt tiếp theo.")}
              onChange={(event) => setDraft({ ...draft, inventoryNote: event.target.value })} />
          </div>}
          {!!view.blockers.length && <p><a href="#closeout-blockers">{t("Xử lý các mục còn thiếu để gửi tổng kết.")}</a></p>}
          <button type="submit" className="primary" disabled={busy || loading || !!view.blockers.length}>
            {t("Gửi Owner duyệt tổng kết")}</button>
        </form>
      </section>}
      {!!view.history.length && <details className={`${base.fold} ${closeout.history}`}>
        <summary>{t("Lịch sử tổng kết")} <strong>{view.history.length}</strong></summary>
        <ol className={closeout.historyList}>{view.history.map((row, index) => <li key={row.at + index}>
          <div className={base.metricHeading}><strong>{t(actions[row.action] ?? row.action)}</strong>
            <time dateTime={row.at}>{clock.format(new Date(row.at))}</time></div>
          {row.note && <p className={styles.result}>{row.note}</p>}
        </li>)}</ol>
      </details>}
    </>}
  </div>;
}
