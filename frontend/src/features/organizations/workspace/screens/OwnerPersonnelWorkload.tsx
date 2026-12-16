"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

type Row = { userId: string; fullName: string | null; assigned: number; inProgress: number; completed: number; campaigns: string[] };

export default function OwnerPersonnelWorkload({ id }: { id: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ source: string; items: Row[] }>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    api<{ source: string; items: Row[] }>(`/api/organizations/${id}/workspace/owner-personnel`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [id, open, revision]);

  return <details className={workspace.workPanel} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Khối lượng công việc của nhân sự")}</summary>
    {error && <p className="notice error" role="alert">{t(error)} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {open && !result && !error && <WorkspaceLoading>{t("Đang tải số liệu…")}</WorkspaceLoading>}
    {result?.source === "unavailable" && <p className="notice">{t("Nguồn dữ liệu tạm thời không khả dụng.")}</p>}
    {result?.source === "available" && <>
      <p>{t("Số liệu tính theo hoạt động mà thành viên phụ trách trực tiếp hoặc phụ trách theo đội.")}</p>
      {!result.items.length && <p>{t("Chưa có phân công trong hồ sơ chiến dịch.")}</p>}
      <ul className={styles.records}>{result.items.map(person => <li key={person.userId}>
        <div><strong>{person.fullName ?? "—"}</strong>
          {!!person.campaigns.length && <p>{person.campaigns.join(" · ")}</p>}</div>
        <div>{t("Được giao")} {person.assigned} · {t("Đang thực hiện")} {person.inProgress} · {t("Hoàn thành")} {person.completed}</div>
      </li>)}</ul>
    </>}
  </details>;
}
