"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { assignmentRoles, type AssignmentRole } from "../../types/campaigns";
import styles from "../CampaignManagement.module.css";
import { ConfirmManagementForm } from "./ManagementFlow";

type Lead = { id: string; userId: string; fullName: string; role: AssignmentRole; isPrimary: boolean; isEligible: boolean };
type Handover = {
  version: string; canChange: boolean; assignments: Lead[];
  candidates: { userId: string; fullName: string; roles: AssignmentRole[] }[];
  history: { oldUserId: string; oldName: string; newName: string; role: AssignmentRole; isPrimary: boolean; reason: string; changedAt: string }[];
};

const impact: Record<AssignmentRole, string> = {
  CAMPAIGN_MANAGER: "Quyền quản lý hồ sơ, lịch và điều hành chiến dịch theo trạng thái hiện tại.",
  VOLUNTEER_COORDINATOR: "Quyền quản lý hồ sơ tình nguyện và nghiệp vụ vận hành theo phân công.",
  FINANCE_MANAGER: "Quyền theo dõi và xử lý ngân sách, quyên góp và hiện vật theo phân công.",
};

export default function CampaignHandoverPanel({ campaignId }: { campaignId: string }) {
  const { t, locale } = useLocale();
  const endpoint = `/api/campaigns/${campaignId}/handover`;
  const [data, setData] = useState<Handover>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [assignmentId, setAssignmentId] = useState("");
  const [newUserId, setNewUserId] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<Handover>(endpoint, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [endpoint, revision]);

  const lead = data?.assignments.find(item => item.id === assignmentId);
  const choices = lead && data ? data.candidates.filter(item => item.userId !== lead.userId && item.roles.includes(lead.role) &&
    !data.assignments.some(assigned => assigned.userId === item.userId && assigned.role === lead.role &&
      (!lead.isPrimary || assigned.isPrimary))) : [];

  async function submit() {
    if (saving || !data?.canChange || !lead || !choices.some(item => item.userId === newUserId)) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      setData(await api<Handover>(endpoint, { method: "POST", body: JSON.stringify({
        version: data.version, assignmentId: lead.id, newUserId, reason: reason.trim(),
      }) }));
      setAssignmentId("");
      setNewUserId("");
      setReason("");
      setMessage("Đã bàn giao và ghi lịch sử.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Chưa bàn giao được.");
    } finally {
      setSaving(false);
    }
  }

  const date = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh",
  });
  return <section className={styles.reviewBlock}>
    <h2>{t("Bàn giao người phụ trách")}</h2>
    {error && <p role="alert">{error}{" "}<button type="button" onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {message && <p role="status">{t(message)}</p>}
    {!data && !error && <p role="status">{t("Đang tải…")}</p>}
    {data && <>
      <h3>{t("Đang phụ trách")}</h3>
      {data.assignments.length ? <ul>{data.assignments.map(item => <li key={item.id}>
        <span translate="no">{item.fullName}</span> · {t(assignmentRoles[item.role])}
        {item.isPrimary && <> · {t("Phụ trách chính")}</>}
        {!item.isEligible && <> · {t("Membership hoặc vai trò đã hết hiệu lực")}</>}
      </li>)}</ul> : <p>{t("Chưa có phân công để bàn giao.")}</p>}
      {data.canChange && data.assignments.length > 0 && <ConfirmManagementForm label={saving ? "Đang lưu…" : "Xác nhận bàn giao"}
        description="Quyền từ phân công cũ sẽ hết hiệu lực và người nhận sẽ được thông báo."
        disabled={saving || !newUserId} onConfirm={() => void submit()}>
        <div className="form-grid">
          <label>{t("Người bàn giao")}
            <select translate="no" value={assignmentId} onChange={event => {
              setAssignmentId(event.target.value); setNewUserId("");
            }} required>
              <option value="">{t("Chọn người bàn giao")}</option>
              {data.assignments.map(item => <option key={item.id} value={item.id}>
                {item.fullName} · {t(assignmentRoles[item.role])}
              </option>)}
            </select>
          </label>
          <label>{t("Người nhận bàn giao")}
            <select translate="no" value={newUserId} onChange={event => setNewUserId(event.target.value)}
              disabled={!lead} required>
              <option value="">{t("Chọn người nhận")}</option>
              {choices.map(item => <option key={item.userId} value={item.userId}>{item.fullName}</option>)}
            </select>
          </label>
        </div>
        {lead && <p>{t(impact[lead.role])} {t("Nhiệm vụ đang thực hiện và lịch sử báo cáo được lưu theo người thực hiện ban đầu.")}</p>}
        {lead && !choices.length && <p>{t("Chưa có thành viên khác đủ điều kiện nhận vai trò này.")}</p>}
        <label>{t("Lý do bàn giao")}
          <textarea maxLength={500} minLength={5} required value={reason}
            onChange={event => setReason(event.target.value)} />
        </label>
      </ConfirmManagementForm>}
      <h3>{t("Lịch sử bàn giao")}</h3>
      {data.history.length ? <ul>{data.history.map(item => <li key={`${item.changedAt}-${item.oldUserId}`}>
        <span translate="no">{item.oldName} → {item.newName}</span> · {t(assignmentRoles[item.role])} · {date.format(new Date(item.changedAt))}
        <p>{item.reason}</p>
      </li>)}</ul> : <p>{t("Chưa có lượt bàn giao.")}</p>}
    </>}
  </section>;
}
