"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import AttendanceForm from "./AttendanceForm";
import { ActivityPhotoReportList, ActivityPhotoComposer } from "./ActivityPhotoReports";
import InKindInventoryPanel from "../budget/InKindInventoryPanel";
import type { Activity, Attendance } from "./operationsTypes";
import styles from "./ActivityFieldWorkPanel.module.css";

type Report = Parameters<typeof ActivityPhotoReportList>[0]["reports"][number];
export type PendingActivityTask = { id: string; name: string };
type Details = {
  version: string; activity: Activity; attendance: Attendance | null; canRecordAttendance: boolean;
  canSendPhoto: boolean; canManageTasks: boolean; openTasks: PendingActivityTask[]; reports: Report[]; canViewInventory?: boolean;
};

function AttendanceMeter({ label, planned, confirmed, present }: { label: string; planned: number; confirmed: number; present: number }) {
  const { t } = useLocale();
  return <div className={styles.meter}>
    <dt>{label}</dt>
    <dd>
      <div className={styles.meterValue}><strong>{present}/{confirmed}</strong><span>{t("Có mặt / Đã xác nhận")}</span></div>
      {confirmed > 0 && <ProgressTrack limit={confirmed} segments={[{ value: present, tone: "positive" }, { value: confirmed - present, tone: "info" }]}
        label={`${label} · ${t("Đã có mặt")} ${present}/${confirmed}`} />}
      <small>{t("Số người theo kế hoạch")} · {planned}</small>
    </dd>
  </div>;
}

export default function ActivityFieldWorkPanel({ campaignId, activityId, workspace, onChange }: {
  campaignId: string; activityId: string; workspace: string; onChange: () => void;
}) {
  const { t } = useLocale();
  const path = `/api/campaigns/${campaignId}/execution/activities/${activityId}`;
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const [editingAttendance, setEditingAttendance] = useState(false);
  const [addingPhoto, setAddingPhoto] = useState(false);
  const editAttendanceButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<Details>(path, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setDetails(result); })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [path, revision]);

  async function saveAttendance(attendance: Attendance) {
    if (!details || saving) return;
    setSaved(false);
    setSaving(true);
    setError("");
    try {
      const result = await api<{ version: string }>(`/api/campaigns/${campaignId}/operations/activities/${activityId}/attendance`,
        { method: "PUT", body: JSON.stringify({ version: details.version, attendance }) });
      setDetails({ ...details, version: result.version, attendance, activity: { ...details.activity, attendance } });
      setSaved(true);
      setEditingAttendance(false);
      editAttendanceButton.current?.focus();
      onChange();
    } catch (failure) { setError((failure as Error).message); }
    finally { setSaving(false); }
  }

  return <LocalizedTree><div className={styles.details}>
    {error && <p className="notice error" role="alert">{t(error)} <button type="button" onClick={() => {
      setError(""); setRevision((current) => current + 1);
    }}>{t("Tải lại")}</button></p>}
    {!details && !error && <p role="status">{t("Đang tải công việc hiện trường…")}</p>}
    {details && <>
      <div className={styles.columns}>
        <section className={styles.card} aria-label={t("Điểm danh thực tế")}>
          <header className={styles.heading}>
            <h4>{t("Điểm danh thực tế")}</h4>
            <StatusPill tone={details.attendance ? "positive" : "warning"}>
              {details.attendance ? t("Đã ghi nhận") : t("Chưa ghi nhận")}
            </StatusPill>
          </header>
          {details.attendance ? <dl className={styles.meters}>
            <AttendanceMeter label={t("Nhân sự")} planned={details.activity.staffNeeded}
              confirmed={details.attendance.staffConfirmed} present={details.attendance.staffPresent} />
            <AttendanceMeter label={t("Tình nguyện viên")} planned={details.activity.volunteersNeeded}
              confirmed={details.attendance.volunteersConfirmed} present={details.attendance.volunteersPresent} />
          </dl> : <p>{t("Chưa ghi nhận quân số.")}</p>}
          {details.canRecordAttendance && <button ref={editAttendanceButton} type="button" className="secondary" aria-expanded={editingAttendance}
            onClick={() => setEditingAttendance(!editingAttendance)}>
            {t(editingAttendance ? "Ẩn biểu mẫu điểm danh" : "Cập nhật quân số")}
          </button>}
          {details.canRecordAttendance && editingAttendance && <AttendanceForm key={activityId} activity={details.activity}
            disabled={saving} onSave={saveAttendance} />}
          {saved && <p role="status">{t("Đã lưu quân số.")}</p>}
        </section>
        <section className={styles.card} aria-label={t("Nhiệm vụ đang mở")}>
          <header className={styles.heading}>
            <h4>{t("Nhiệm vụ đang mở")}</h4>
            <StatusPill tone={details.openTasks.length ? "warning" : "positive"}>{details.openTasks.length}</StatusPill>
          </header>
          {details.openTasks.length ? <ul className={styles.tasks}>
            {details.openTasks.map((task) => <li key={task.id}>{task.name}</li>)}
          </ul> : <p>{t("Không còn nhiệm vụ mở.")}</p>}
          {details.canManageTasks && <Link className="secondary" href={workspace + "/field-work#activity-" + activityId}>{t("Mở danh sách nhiệm vụ")}</Link>}
        </section>
      </div>
      <section className={styles.card} aria-label={t("Minh chứng")}>
        <header className={styles.heading}>
          <h4>{t("Minh chứng")}</h4>
          {details.canSendPhoto && <button type="button" className="secondary" aria-expanded={addingPhoto}
            onClick={() => setAddingPhoto(!addingPhoto)}>{t(addingPhoto ? "Đóng biểu mẫu thêm ảnh" : "Thêm ảnh minh chứng")}</button>}
        </header>
        {details.canSendPhoto && addingPhoto && <div className={styles.composer}>
          <p>{t("Chọn hoặc chụp ảnh JPG, PNG tối đa 5 MB. Bạn có thể thêm ghi chú trước khi gửi.")}</p>
          <ActivityPhotoComposer campaignId={campaignId} activityId={activityId} expanded onSent={(report) => {
            setDetails((current) => current && ({ ...current, reports: [report, ...current.reports.filter((row) => row.id !== report.id)] }));
            setRevision((current) => current + 1);
            onChange();
          }} />
        </div>}
        {details.reports.length ? <ActivityPhotoReportList campaignId={campaignId} reports={details.reports} /> :
          <p>{t("Chưa có ảnh minh chứng.")}</p>}
      </section>
      {details.canViewInventory && <details className={styles.inventory}>
        <summary>{t("Kho và bàn giao hiện vật")}</summary>
        <InKindInventoryPanel campaignId={campaignId} activityId={activityId} />
      </details>}
    </>}
  </div></LocalizedTree>;
}
