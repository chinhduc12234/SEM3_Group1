"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { ReactNode } from "react";
import { api, ApiError, apiBlob } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import styles from "./CampaignReadinessScreen.module.css";
import { ConfirmManagementForm } from "./components/ManagementFlow";

const kinds: Record<string, string> = { SAFETY: "An toàn", WEATHER: "Thời tiết", VENUE: "Địa điểm",
  STAFFING: "Nhân sự", SUPPLIES: "Vật tư", OTHER: "Khác" };
const severity: Record<string, string> = { LOW: "Thấp", MEDIUM: "Trung bình", HIGH: "Cao", CRITICAL: "Nghiêm trọng" };
const departments: Record<string, string> = { CAMPAIGN_MANAGER: "Chiến dịch", VOLUNTEER_COORDINATOR: "Vận hành", FINANCE_MANAGER: "Tài chính" };
const actions: Record<string, string> = { SUSPEND: "Tạm dừng", RESUME: "Tiếp tục", TERMINATE: "Kết thúc sớm" };
type Incident = { id: string; kind: string; severity: string; description: string; occurredAt: string;
  evidenceId: string | null;
  activityIds: string[]; assessments: { department: string; assessment: string; submittedAt: string }[];
  decisions: { action: string; reason: string; decidedAt: string }[] };
type Evidence = { id: string; teamId: string; activityId: string; sentAt: string };
type View = { version: string; canReport: boolean; assessmentDepartments: string[]; canDecide: boolean; evidence: Evidence[];
  lifecycleStatus: string | null; suspendedIncidentId: string | null;
  activities: { id: string; date: string | null; title: string }[]; incidents: Incident[] };
type Impact = { affectedVolunteers: number | null; plannedExpenses: number; actualExpenses: number;
  donations: { confirmedSandboxAmount: number; items: { budgetItemId: string; name: string; unit: string; remainingQuantity: number }[] } | null };

export default function CampaignIncidentsPanel({ campaignId }: { campaignId: string }) {
  const { locale, t } = useLocale();
  const [view, setView] = useState<View>();
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [impacts, setImpacts] = useState<Record<string, Impact>>({});
  const endpoint = `/api/campaigns/${campaignId}/incidents`;
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "VND" });

  useEffect(() => {
    const controller = new AbortController();
    api<View>(endpoint, { signal: controller.signal }).then(setView).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 403) setForbidden(true);
      else setError(failure.message);
    });
    return () => controller.abort();
  }, [endpoint, revision]);

  async function submit(form: HTMLFormElement, path: string, map: (input: FormData) => object) {
    if (busy || !view) return;
    setBusy(true);
    setError("");
    try {
      const body = { ...map(new FormData(form)), version: view.version };
      setView(await api<View>(endpoint + path, { method: "POST", body: JSON.stringify(body) }));
      setImpacts({});
      form.reset();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setRevision(value => value + 1);
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function loadImpact(id: string) {
    setBusy(true);
    setError("");
    try {
      const next = await api<Impact>(`${endpoint}/${id}/impact`);
      setImpacts(previous => ({ ...previous, [id]: next }));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function downloadEvidence(evidence: Evidence) {
    setBusy(true);
    setError("");
    try {
      const file = await apiBlob(`/api/campaigns/${campaignId}/team-execution/teams/${evidence.teamId}/activities/${evidence.activityId}/evidence/${evidence.id}`);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.type === "image/png" ? "give-aid-evidence.png" : "give-aid-evidence.jpg";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  function options(entries: Record<string, string>): ReactNode {
    return Object.entries(entries).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>);
  }

  if (forbidden) return null;
  return <section className={styles.panel} id="incidents" aria-busy={busy || (!view && !error)}>
    <h2>{t("Sự cố khi triển khai")}</h2>
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {!view && !error && <p role="status">{t("Đang tải hồ sơ sự cố…")}</p>}
    {view?.lifecycleStatus === "SUSPENDED" && <p className="notice">{t("Đang tạm dừng. Bộ phận phụ trách cần gửi báo cáo mới trước khi Owner cho tiếp tục.")}</p>}
    {view?.lifecycleStatus === "TERMINATED" && <p className="notice">{t("Đã kết thúc sớm. Tiếp tục đối soát và tổng kết trong hồ sơ chiến dịch.")}</p>}
    {view?.canReport && <details className={styles.fold}>
      <summary>{t("Ghi nhận sự cố")}</summary>
      <form className="form" onSubmit={event => {
        event.preventDefault();
        void submit(event.currentTarget, "", input => ({
          kind: input.get("kind"), severity: input.get("severity"), description: input.get("description"),
          evidenceId: input.get("evidenceId") || null,
          occurredAt: new Date(String(input.get("occurredAt"))).toISOString(), activityIds: input.getAll("activityIds"),
        }));
      }}>
        <label>{t("Loại sự cố")}<select name="kind" required>{options(kinds)}</select></label>
        <label>{t("Mức độ")}<select name="severity" required>{options(severity)}</select></label>
        <label>{t("Thời điểm xảy ra theo giờ thiết bị")}<input type="datetime-local" name="occurredAt" step="1" required /></label>
        <label>{t("Mô tả nội bộ")}<textarea name="description" required minLength={10} maxLength={2000} /></label>
        <details><summary>{t("Hoạt động bị ảnh hưởng")}</summary>
          {view.activities.map(activity => <label key={activity.id}>
            <input type="checkbox" name="activityIds" value={activity.id} /> {activity.title} {activity.date && `· ${activity.date}`}
          </label>)}
        </details>
        {!!view.evidence.length && <label>{t("Minh chứng hiện trường đã tải lên")}<select name="evidenceId">
          <option value="">{t("Chưa chọn minh chứng")}</option>
          {view.evidence.slice(0, 100).map(evidence => <option key={evidence.id} value={evidence.id}>
            {view.activities.find(activity => activity.id === evidence.activityId)?.title} · {time.format(new Date(evidence.sentAt))}
          </option>)}
        </select></label>}
        <button disabled={busy}>{t("Lưu sự cố")}</button>
      </form>
    </details>}
    {view?.incidents.length === 0 && <p>{t("Chưa có hồ sơ sự cố.")}</p>}
    {view?.incidents.map(incident => {
      const allowed = view.canDecide && incident.id === view.suspendedIncidentId ? ["RESUME", "TERMINATE"]
        : view.canDecide && !view.lifecycleStatus && incident.decisions.length === 0 ? ["SUSPEND"] : [];
      const impact = impacts[incident.id];
      const evidence = view.evidence.find(item => item.id === incident.evidenceId);
      return <details key={incident.id} className={styles.fold}>
        <summary>{t(kinds[incident.kind])} · {time.format(new Date(incident.occurredAt))}{" "}
          <StatusPill tone={incident.severity === "CRITICAL" ? "danger" : "neutral"}>{t(severity[incident.severity])}</StatusPill></summary>
        <p>{incident.description}</p>
        {evidence && <button className="secondary" type="button" disabled={busy} onClick={() => void downloadEvidence(evidence)}>
          {t("Tải minh chứng hiện trường")}
        </button>}
        {!!incident.activityIds.length && <ul>{view.activities.filter(activity => incident.activityIds.includes(activity.id))
          .map(activity => <li key={activity.id}>{activity.title}</li>)}</ul>}
        <button className="secondary" type="button" disabled={busy} onClick={() => void loadImpact(incident.id)}>
          {t(impact ? "Cập nhật số liệu ảnh hưởng" : "Xem số liệu ảnh hưởng")}
        </button>
        {impact && <div>
          <p>{t("Tình nguyện viên đã xác nhận thuộc phạm vi ảnh hưởng")} {impact.affectedVolunteers ?? t("Số liệu tạm thời không khả dụng")}</p>
          <p>{t("Dự toán chiến dịch")} {money.format(impact.plannedExpenses)} · {t("Chi thực tế")} {money.format(impact.actualExpenses)}</p>
          {impact.donations ? <>
            <p>{t("Quyên góp đã xác nhận")} {money.format(impact.donations.confirmedSandboxAmount)}</p>
            <ul>{impact.donations.items.map(item => <li key={item.budgetItemId}>
              {item.name} · {t("Hiện vật còn lại")} {item.remainingQuantity} {item.unit}
            </li>)}</ul>
          </> : <p>{t("Số liệu quyên góp tạm thời không khả dụng")}</p>}
        </div>}
        {incident.assessments.map(item => <p key={item.department}>
          <strong>{t(departments[item.department])}</strong> · <time dateTime={item.submittedAt}>{time.format(new Date(item.submittedAt))}</time><br />
          {item.assessment}
        </p>)}
        {incident.decisions.map(item => <p key={item.decidedAt}><strong>{t(actions[item.action])}</strong> ·
          {" "}{time.format(new Date(item.decidedAt))}<br />{item.reason}</p>)}
        {!!view.assessmentDepartments.length && <form className="form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void submit(event.currentTarget, `/${incident.id}/assessments`,
            input => ({ department: input.get("department"), assessment: input.get("assessment") }));
        }}>
          <label>{t("Bộ phận gửi báo cáo")}<select name="department" required>
            {options(Object.fromEntries(view.assessmentDepartments.map(role => [role, departments[role]])))}
          </select></label>
          <label>{t("Báo cáo tình hình và phương án xử lý")}<textarea name="assessment" required minLength={10} maxLength={2000} /></label>
          <button disabled={busy}>{t("Gửi báo cáo sự cố")}</button>
        </form>}
        {!!allowed.length && <ConfirmManagementForm className="form" label="Áp dụng quyết định"
          description="Hệ thống sẽ cập nhật trạng thái và thông báo cho người bị ảnh hưởng."
          disabled={busy} onConfirm={form => void submit(form, `/${incident.id}/decision`,
            input => ({ action: input.get("action"), reason: input.get("reason") }))}>
          <label>{t("Quyết định của Owner")}<select name="action" required>
            {options(Object.fromEntries(allowed.map(action => [action, actions[action]])))}
          </select></label>
          <label>{t("Lý do quyết định")}<textarea name="reason" required minLength={10} maxLength={2000} /></label>
        </ConfirmManagementForm>}
      </details>;
    })}
  </section>;
}
