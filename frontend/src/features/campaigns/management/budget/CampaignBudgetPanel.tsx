import { toast } from "@/shared/ui/feedback";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack } from "@/shared/ui/StatusVisuals";
import type { Campaign } from "../../types/campaigns";
import { formatCampaignDate } from "../../formatCampaignDate";
import styles from "../CampaignManagement.module.css";
import finance from "./BudgetDashboard.module.css";
import CampaignBudgetSummary, { BudgetFigures, BudgetStatus, ExpenseVariance } from "./CampaignBudgetSummary";
import BudgetReceivingFields from "./BudgetReceivingFields";
import CampaignDonationsTab from "./CampaignDonationsTab";
import UnplannedExpensePanel from "./UnplannedExpensePanel";
import TeamExpensePanel from "../TeamExpensePanel";
import { ManagementSections } from "../components/ManagementFlow";
import flow from "../components/ManagementFlow.module.css";
import { calculateBudget, emptyBudget, eventScopes, expenseAmount, formatBudgetAmount,
  type BudgetCatalogOption, type BudgetExpense, type BudgetFunding, type BudgetPlan, type BudgetView } from "./budget";

const tabs = [
  ["expenses", "Dự toán chi phí", "Thêm khoản cần chi, đơn vị, số lượng và đơn giá."],
  ["funding", "Nguồn vốn", "Ghi nguồn vốn dự kiến và đánh dấu những khoản đã xác nhận."],
  ["fundraising", "Kế hoạch gây quỹ", "Đặt thời hạn, mục tiêu và cách xử lý nếu quyên góp thiếu."],
  ["receiving", "Phương thức tiếp nhận", "Cấu hình cách nhận tiền và hiện vật của chương trình."],
  ["actuals", "Chi thực tế", "Ghi tiền đã chi theo khoản dự toán và xử lý đề nghị chi phát sinh của đội."],
  ["donations", "Ủng hộ và tiếp nhận", "Đối chiếu tiền ủng hộ, lịch giao và hiện vật đã nhận."],
  ["overview", "Tổng hợp dự toán", "Đối chiếu số tiền cần chi, nguồn vốn và ngưỡng tối thiểu."],
] as const;

function BudgetItemHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <header className={finance.itemHeader}><h4>{title}</h4>{children && <strong>{children}</strong>}</header>;
}

function textField(label: string, value: string, change: (value: string) => void, maxLength = 200) {
  return <label>{label}<input maxLength={maxLength} value={value} onChange={(event) => change(event.target.value)} /></label>;
}

function longField(label: string, value: string, change: (value: string) => void) {
  return <label>{label}<textarea rows={3} maxLength={2000} value={value} onChange={(event) => change(event.target.value)} /></label>;
}

function numberField(label: string, value: number, change: (value: number) => void, min = 0, max = 1_000_000_000_000_000) {
  return <label>{label}<input type="number" step={1} min={min} max={max} value={value}
    onChange={(event) => change(Number.isNaN(event.target.valueAsNumber) ? min : event.target.valueAsNumber)} /></label>;
}

function BudgetReferenceSelect({ label, entries, code, savedName, optional, onChange }: {
  label: string; entries: BudgetCatalogOption[]; code?: string | null; savedName?: string | null; optional?: boolean;
  onChange: (entry: BudgetCatalogOption | undefined) => void;
}) {
  const { t } = useLocale();
  const saved = entries.find((entry) => entry.id === code);
  const legacy = !code && !!savedName;
  return <label>{t(label)}<select value={legacy ? "__legacy" : code ?? ""} onChange={(event) => {
    const entry = entries.find((item) => item.id === event.target.value && item.isActive);
    onChange(entry);
  }}>
    <option value="">{t(optional ? "Chưa phân loại" : "Chọn đơn vị tính")}</option>
    {legacy && <option value="__legacy" disabled>{savedName} {t("(đã lưu trong hồ sơ)")}</option>}
    {code && !saved && <option value={code} disabled>{savedName ?? code} {t("(đã lưu trong hồ sơ)")}</option>}
    {entries.filter((entry) => entry.isActive || entry.id === code).map((entry) =>
      <option key={entry.id} value={entry.id} disabled={!entry.isActive}>
        {entry.id === code ? savedName ?? entry.name : entry.name}{!entry.isActive && " " + t("(ngừng sử dụng)")}
      </option>)}
  </select></label>;
}

function updateRow<T extends { id: string }>(rows: T[], id: string, patch: Partial<T>) {
  return rows.map((row) => row.id === id ? { ...row, ...patch } : row);
}

function ActualExpenseForm({ expense, disabled, live, onSave }: {
  expense: BudgetExpense; disabled: boolean; live: boolean; onSave: (amount: number | null, note: string) => void;
}) {
  const [amount, setAmount] = useState(expense.actualAmount?.toString() ?? "");
  const [note, setNote] = useState(expense.actualNote ?? "");
  const actual = amount === "" ? null : Number(amount);
  const valid = actual === null || (Number.isInteger(actual) && actual >= 0 && actual <= 1_000_000_000_000_000);
  const needsReason = live && actual !== null && actual > expenseAmount(expense);
  return <details className={flow.disclosure}>
    <summary>{expense.name || "Khoản chi chưa có tên"} · {expense.actualAmount == null ? "Chưa ghi nhận" : formatBudgetAmount(expense.actualAmount)}</summary>
    <div className={styles.operationsItem}>
    <ExpenseVariance expense={expense} compact />
    <label>Số tiền đã chi (VND)
      <input type="number" min={0} max={1_000_000_000_000_000} step={1} value={amount}
        disabled={disabled} aria-invalid={!valid} onChange={(event) => setAmount(event.target.value)} />
    </label>
    {actual !== null && (live || !!expense.actualNote) && <label>{needsReason ? "Lý do vượt dự toán" : "Ghi chú chi thực tế"}
      <textarea value={note} maxLength={500} disabled={disabled} required={needsReason}
        onChange={(event) => setNote(event.target.value)} />
    </label>}
    <button type="button" className="secondary" disabled={disabled || !valid || (needsReason && !note.trim()) ||
        (actual === (expense.actualAmount ?? null) && note.trim() === (expense.actualNote ?? ""))}
      onClick={() => onSave(actual, note)}>Lưu chi thực tế</button>
    </div>
  </details>;
}

export default function CampaignBudgetPanel({ campaign }: { campaign: Campaign }) {
  const { t, locale } = useLocale();
  const [view, setView] = useState<BudgetView>();
  const [plan, setPlan] = useState<BudgetPlan>(emptyBudget);
  const [tab, setTab] = useState<(typeof tabs)[number][0]>(campaign.status === "PUBLISHED" ? "actuals" : "expenses");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [activityFilter, setActivityFilter] = useState("");
  const endpoint = `/api/campaigns/${campaign.id}/budget`;
  const detail = `/organizations/${campaign.organizationId}/manage/campaigns/${campaign.id}`;
  useEffect(() => {
    const controller = new AbortController();
    api<BudgetView>(endpoint, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setView(result);
      setPlan(result.plan ?? emptyBudget);
      if (result.canViewDonations && new URLSearchParams(window.location.search).get("tab") === "donations")
        setTab("donations");
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [endpoint, retry]);

  function edit(change: (current: BudgetPlan) => BudgetPlan) {
    setPlan(change);
    setMessage("");
  }

  async function save(confirm: boolean) {
    if (!view?.canEdit || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await api<BudgetView>(endpoint, {
        method: "PUT", body: JSON.stringify({ version: view.version, plan, confirm }),
      });
      setView(result);
      setPlan(result.plan ?? emptyBudget);
      if (confirm) setTab("overview");
      toast.success(t(confirm ? "Đã xác nhận ngân sách." : "Đã lưu bản nháp ngân sách."));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveActual(expenseId: string, actualAmount: number | null, note: string) {
    if (!view?.canRecordActuals || !view.confirmedAt || plan !== view.plan || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await api<BudgetView>(`${endpoint}/expenses/${expenseId}/actual`, {
        method: "PUT", body: JSON.stringify({ version: view.version, actualAmount, note }),
      });
      setView(result);
      setPlan(result.plan ?? emptyBudget);
      toast.success(t("Đã lưu chi thực tế."));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadQr(file: File) {
    const bank = plan.receiving?.bank;
    if (!view?.canEdit || !bank || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const body = new FormData();
      body.set("version", view.version);
      body.set("kind", "FUNDRAISING_QR");
      body.set("file", file);
      const updated = await api<Campaign>(`/api/campaigns/${campaign.id}/media`, { method: "POST", body });
      const qrMediaId = updated.media.find((media) => media.kind === "FUNDRAISING_QR")?.id;
      if (!qrMediaId) throw new Error("Không tìm thấy ảnh QR đã tải.");
      setView({ ...view, version: updated.version, confirmedAt: updated.budgetConfirmedAt });
      setPlan({ ...plan, receiving: { bank: { ...bank, qrMediaId }, goods: plan.receiving?.goods ?? null } });
      setMessage("Đã tải ảnh QR. Hãy lưu cấu hình tiếp nhận.");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (view && !view.canEdit && !view.canRecordActuals && !view.canViewDonations)
    return <p className="notice">Hồ sơ hiện không cho phép chỉnh sửa ngân sách. Bạn có thể xem dự toán từ trang chi tiết.</p>;

  const totals = calculateBudget(plan);
  const funding = plan.fundraising;
  const activeCategories = view?.categories.filter((category) => category.isActive !== false) ?? [];
  const defaultCategory = activeCategories.find(({ id }) => id === "OTHER") ?? activeCategories[0];
  const coverage = totals.estimated > 0 ? Math.floor(totals.confirmedFunding / totals.estimated * 100) : 0;
  const visibleTabs = tabs.filter(([key]) => view?.canEdit || key === "overview" || key === "actuals" || (key === "donations" && view?.canViewDonations));
  const [, activeTabLabel, activeTabHelp] = tabs.find(([key]) => key === tab) ?? tabs[0];
  return <section data-ui="surface" className={finance.editor} aria-labelledby="budget-title">
    <header className={finance.sectionHeader}>
      <div><h2 id="budget-title">Quản lý ngân sách</h2>
        {view && <BudgetStatus confirmedAt={view.confirmedAt} needsReview={view.needsReview} />}</div>
      {view && <Link className={finance.recordLink} href={`${detail}?tab=operations`}>Xem kế hoạch vận hành <span aria-hidden="true">↗</span></Link>}
    </header>
    {error && <p className="notice error" role="alert">{error} <button className="quiet" type="button" disabled={busy}
      onClick={() => { setError(""); setRetry((count) => count + 1); }}>Tải lại bản đã lưu</button></p>}
    {message && <p className="notice success" role="status">{message}</p>}
    {!view && !error && <p role="status">Đang tải ngân sách…</p>}
    {view && <>
      {view.needsReview && <p className="notice">Lịch hoặc quy mô vận hành đã thay đổi. Hãy rà soát và xác nhận lại dự toán.</p>}
      <ManagementSections items={visibleTabs.map(([key, title]) => ({ key, title }))} value={tab} onChange={setTab}
        label="Các phần kế hoạch ngân sách" />
      <div className={flow.sectionLead}><h3 id="budget-section-title">{activeTabLabel}</h3><p>{activeTabHelp}</p></div>
      {tab === "overview" && <BudgetFigures totals={totals} minimum={plan.minimumAmount} dashboard />}
      {tab === "overview" && totals.estimated > 0 && <div className={finance.coverage}>
        <p>{t("Tỷ lệ dự toán đã có vốn")} <strong>{coverage.toLocaleString(locale)}%</strong></p>
        <ProgressTrack limit={totals.estimated} segments={[{ value: totals.confirmedFunding, tone: "positive" }]}
          label={t("Tỷ lệ dự toán đã có vốn")} />
      </div>}
      <fieldset id="budget-section" aria-labelledby="budget-section-title" className={`${styles.conceptForm} ${finance.form}`} disabled={busy}>
        {tab === "expenses" && <>
          {campaign.concept?.parentCampaignId && <label>Phạm vi ngân sách sự kiện
            <select value={plan.eventScope ?? ""} onChange={(event) => {
              const scope = event.target.value as BudgetPlan["eventScope"] | "";
              edit((current) => ({ ...current, eventScope: scope || null }));
            }}>
              <option value="">Chọn phạm vi</option>
              {Object.entries(eventScopes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>}
          {plan.expenses.length === 0 && <p className={finance.empty}>Chưa có khoản chi.</p>}
          {plan.expenses.map((expense, index) => {
            const patch = (value: Partial<BudgetExpense>) => edit((current) => ({ ...current, expenses: updateRow(current.expenses, expense.id, value) }));
            return <section className={styles.operationsItem} key={expense.id}>
              <BudgetItemHeader title={expense.name || `Khoản chi ${index + 1}`}>{formatBudgetAmount(expenseAmount(expense))}</BudgetItemHeader>
              <div className={`${styles.operationsFields} ${finance.itemFields}`}>
                {textField("Tên khoản chi", expense.name, (name) => patch({ name }))}
                <label>Nhóm chi phí<select value={expense.category} onChange={(event) => patch({ category: event.target.value })}>
                  {view.categories.filter((category) => category.isActive !== false || category.id === expense.category)
                    .map((category) => <option key={category.id} value={category.id}>
                      {category.name}{category.isActive === false && " (ngừng sử dụng)"}
                    </option>)}
                  {!view.categories.some(({ id }) => id === expense.category) && <option value={expense.category}>{expense.category}</option>}
                </select></label>
                {numberField("Số lượng", expense.quantity, (quantity) => patch({ quantity }), 1, 100000)}
                <BudgetReferenceSelect label="Đơn vị tính" entries={view.units} code={expense.unitCode} savedName={expense.unit}
                  onChange={(entry) => patch({ unitCode: entry?.id ?? null, unit: entry?.name ?? "" })} />
                {numberField("Số ngày", expense.days, (days) => patch({ days }), 1, 366)}
                {numberField("Đơn giá (VND)", expense.unitPrice, (unitPrice) => patch({ unitPrice }))}
                <label>Hoạt động liên quan<select value={expense.activityId ?? ""} onChange={(event) => patch({ activityId: event.target.value || null })}>
                  <option value="">Dùng chung</option>
                  {expense.activityId && !view.activities.some(({ id }) => id === expense.activityId) &&
                    <option value={expense.activityId}>Hoạt động đã thay đổi · Chọn lại</option>}
                  {view.activities.map((activity) => <option key={activity.id} value={activity.id}>
                    {formatCampaignDate(activity.date)} · {activity.title} ({activity.staffNeeded} nhân sự, {activity.volunteersNeeded} TNV)
                  </option>)}
                </select></label>
                {longField("Ghi chú khoản chi", expense.notes, (notes) => patch({ notes }))}
                {longField("Căn cứ đơn giá", expense.priceBasis ?? "", (priceBasis) => patch({ priceBasis }))}
              </div>
              <button type="button" className="quiet" onClick={() => edit((current) => ({ ...current, expenses: current.expenses.filter(({ id }) => id !== expense.id) }))}>Bỏ khoản chi</button>
            </section>;
          })}
          {!defaultCategory && <p className={finance.empty}>Chưa có nhóm chi phí đang sử dụng.</p>}
          <button type="button" className="secondary" disabled={!defaultCategory || plan.expenses.length >= 200} onClick={() => {
            if (!defaultCategory) return;
            const row: BudgetExpense = { id: crypto.randomUUID(), name: "", category: defaultCategory.id, quantity: 1, unit: "", days: 1, unitPrice: 0, activityId: null, notes: "" };
            edit((current) => ({ ...current, expenses: [...current.expenses, row] }));
          }}>Thêm khoản chi</button>
        </>}
        {tab === "funding" && <>
          {plan.funding.length === 0 && <p className={finance.empty}>Chưa có nguồn vốn.</p>}
          {plan.funding.map((source, index) => {
            const patch = (value: Partial<BudgetFunding>) => edit((current) => ({ ...current, funding: updateRow(current.funding, source.id, value) }));
            return <section className={styles.operationsItem} key={source.id}>
              <BudgetItemHeader title={source.name || `Nguồn vốn ${index + 1}`}>{formatBudgetAmount(source.amount)}</BudgetItemHeader>
              <div className={`${styles.operationsFields} ${finance.itemFields}`}>
                {textField("Tên nguồn vốn", source.name, (name) => patch({ name }))}
                <BudgetReferenceSelect label="Loại nguồn vốn" entries={view.fundingTypes} code={source.sourceTypeCode}
                  savedName={source.sourceTypeName} optional
                  onChange={(entry) => patch({ sourceTypeCode: entry?.id ?? null, sourceTypeName: entry?.name ?? null })} />
                {numberField("Số tiền (VND)", source.amount, (amount) => patch({ amount }))}
                <label>Trạng thái nguồn vốn<select value={source.confirmed ? "confirmed" : "expected"}
                  onChange={(event) => patch({ confirmed: event.target.value === "confirmed" })}>
                  <option value="expected">Dự kiến</option><option value="confirmed">Đã xác nhận</option>
                </select></label>
                {longField("Ghi chú nguồn vốn", source.notes, (notes) => patch({ notes }))}
              </div>
              <button type="button" className="quiet" onClick={() => edit((current) => ({ ...current, funding: current.funding.filter(({ id }) => id !== source.id) }))}>Bỏ nguồn vốn</button>
            </section>;
          })}
          <button type="button" className="secondary" disabled={plan.funding.length >= 100} onClick={() => {
            const row: BudgetFunding = { id: crypto.randomUUID(), name: "", amount: 0, confirmed: false, notes: "" };
            edit((current) => ({ ...current, funding: [...current.funding, row] }));
          }}>Thêm nguồn vốn</button>
          <div className={styles.reviewBlock}>
            {numberField("Ngưỡng tối thiểu để triển khai (VND)", plan.minimumAmount, (minimumAmount) => edit((current) => ({ ...current, minimumAmount })))}
            {longField("Giải trình ngân sách và ngưỡng tối thiểu", plan.rationale, (rationale) => edit((current) => ({ ...current, rationale })))}
          </div>
        </>}
        {tab === "fundraising" && <section className={styles.reviewBlock}>
          <p>Mục tiêu cần huy động bằng tổng dự toán trừ nguồn vốn đã xác nhận.</p>
          {totals.fundraisingGoal > 0 && <div className={`${styles.operationsFields} ${finance.itemFields}`}>
            {([["opensOn", "Ngày dự kiến mở quyên góp"], ["closesOn", "Ngày dự kiến kết thúc"]] as const).map(([key, title]) =>
              <label key={key}>{title}<input type="date" value={funding[key] ?? ""} onChange={(event) => {
                const date = event.target.value || null;
                edit((current) => ({ ...current, fundraising: { ...current.fundraising, [key]: date } }));
              }} /></label>)}
            {longField("Mục đích sử dụng tiền", funding.purpose, (purpose) => edit((current) => ({ ...current, fundraising: { ...current.fundraising, purpose } })))}
            {longField("Xử lý khi thiếu nguồn lực", funding.shortfallPolicy, (shortfallPolicy) => edit((current) => ({ ...current, fundraising: { ...current.fundraising, shortfallPolicy } })))}
            {longField("Giải thích tài chính dự kiến công khai", funding.publicExplanation, (publicExplanation) => edit((current) => ({ ...current, fundraising: { ...current.fundraising, publicExplanation } })))}
            <fieldset className={finance.choices}>
              <legend>Nhóm chi phí kêu gọi hỗ trợ</legend>
              {view.categories.filter(({ id, isActive }) => funding.categories.includes(id) ||
                  (isActive !== false || view.plan?.fundraising.categories.includes(id)) && plan.expenses.some((row) => row.category === id))
                .map(({ id, name }) => <label className={finance.check} key={id}><input type="checkbox" checked={funding.categories.includes(id)} onChange={(event) => {
                  const checked = event.target.checked;
                  edit((current) => ({ ...current, fundraising: { ...current.fundraising,
                    categories: checked ? [...current.fundraising.categories, id] : current.fundraising.categories.filter((category) => category !== id) } }));
                }} /> {name}</label>)}
              <label className={finance.check}><input type="checkbox" checked={funding.allowOverGoal} onChange={(event) => {
                const allowOverGoal = event.target.checked;
                edit((current) => ({ ...current, fundraising: { ...current.fundraising, allowOverGoal } }));
              }} /> Cho phép vượt mục tiêu</label>
            </fieldset>
          </div>}
        </section>}
        {tab === "receiving" && <BudgetReceivingFields receiving={plan.receiving} expenses={plan.expenses} campaignId={campaign.id}
          revision={view.version} onChange={(receiving) => edit((current) => ({ ...current, receiving }))}
          onUpload={(file) => void uploadQr(file)} />}
        {tab === "overview" && <CampaignBudgetSummary campaignId={campaign.id} view={view} plan={plan} totals={totals} />}
        {tab === "actuals" && <>
          {campaign.status === "PUBLISHED" && <TeamExpensePanel campaignId={campaign.id} collapsible
            onChange={() => setRetry((value) => value + 1)} />}
          {view.confirmedAt && view.activities.length > 0 && <label>Lọc khoản chi theo hoạt động
            <select value={activityFilter} onChange={(event) => setActivityFilter(event.target.value)}>
              <option value="">Tất cả hoạt động</option>
              <option value="unassigned">Không gắn hoạt động</option>
              {view.activities.map((item) => <option key={item.id} value={item.id}>
                {[item.date, item.title].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>}
          {view.confirmedAt && <UnplannedExpensePanel endpoint={endpoint} view={view} filter={activityFilter}
            disabled={busy || plan !== view.plan}
            onSave={(result) => { setView(result); setPlan(result.plan ?? emptyBudget); }} />}
          {!view.confirmedAt && <p className={finance.empty}>Hãy xác nhận ngân sách trước khi ghi chi thực tế.</p>}
          {view.confirmedAt && plan.expenses.length === 0 && <p className={finance.empty}>Chưa có khoản chi.</p>}
          {view.confirmedAt && plan !== view.plan && <p className="notice">Lưu thay đổi của dự toán trước khi ghi chi thực tế.</p>}
          {view.confirmedAt && plan.expenses.filter((expense) => !activityFilter || (expense.activityId ?? "unassigned") === activityFilter)
            .map((expense) => <ActualExpenseForm key={`${expense.id}:${expense.actualAmount}:${expense.actualNote}`}
            expense={expense} disabled={!view.canRecordActuals || plan !== view.plan} live={view.canRecordUnplanned}
            onSave={(amount, note) => void saveActual(expense.id, amount, note)} />)}
        </>}
        {tab === "donations" && view.canViewDonations && <CampaignDonationsTab campaignId={campaign.id}
          activities={view.activities} readOnly={!view.canRecordActuals} />}
        {view.canEdit && tab !== "actuals" && <div className={finance.saveBar}>
          <span role="status">{plan !== (view.plan ?? emptyBudget) ? "Có thay đổi chưa lưu" : "Mọi thay đổi đã được lưu"}</span>
          <button type="button" className="secondary" onClick={() => void save(false)}>Lưu bản nháp ngân sách</button>
          <button type="button" onClick={() => void save(true)}>Gửi xác nhận ngân sách</button>
        </div>}
      </fieldset>
    </>}
  </section>;
}
