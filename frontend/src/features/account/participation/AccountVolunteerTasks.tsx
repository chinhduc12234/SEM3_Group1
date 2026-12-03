"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/shared/api/api";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import { ActivityList } from "../components/AccountActivity";
import { statuses, statusTone } from "./VolunteerActivityData";

type Task = {
  assignmentId: string; campaignId: string; name: string; description: string; startTime: string | null;
  endTime: string | null; assignmentStatus: string; volunteerNote: string | null;
  responseAvailability?: "AVAILABLE" | "LOCKED" | "CANCELLED" | "INACTIVE" | "UNAVAILABLE";
};

export default function AccountVolunteerTasks({ campaignFilter }: { campaignFilter?: string }) {
  const [tasks, setTasks] = useState<Task[]>();
  const [taskError, setTaskError] = useState("");
  const [reporting, setReporting] = useState("");
  const [taskBusy, setTaskBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [revision, setRevision] = useState(0);
  const writeRevision = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const revisionAtRead = writeRevision.current;
    const isCurrent = () => !controller.signal.aborted && revisionAtRead === writeRevision.current;
    api<Task[]>("/api/volunteers/me/tasks", { signal: controller.signal })
      .then((rows) => { if (isCurrent()) setTasks(rows); })
      .catch((reason: Error) => {
        if (isCurrent()) {
          setTaskError(reason.message);
          setTasks((rows) => rows?.map((row) => row.responseAvailability === "AVAILABLE"
            ? { ...row, responseAvailability: "UNAVAILABLE" } : row));
        }
      })
      .finally(() => { if (isCurrent()) setChecking(false); });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    function refreshOnFocus() {
      setChecking(true);
      setRevision((value) => value + 1);
    }
    window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  }, []);

  async function replyToTask(id: string, accept: boolean, note?: string) {
    if (taskBusy || checking || tasks?.find((task) => task.assignmentId === id)?.responseAvailability !== "AVAILABLE") return;
    writeRevision.current++;
    setTaskBusy(true);
    setTaskError("");
    try {
      const updated = await api<Task>(`/api/volunteers/me/tasks/${id}/response`, {
        method: "POST", body: JSON.stringify({ accept, note }),
      });
      setTasks((current) => current?.map((task) => task.assignmentId === id ? updated : task));
      setReporting("");
    } catch (reason) {
      setTaskError((reason as Error).message);
      if (reason instanceof ApiError && [403, 404, 409, 503].includes(reason.status)) {
        setTasks((rows) => rows?.map((row) => row.assignmentId === id
          ? { ...row, responseAvailability: "UNAVAILABLE" } : row));
      }
    } finally {
      writeRevision.current++;
      setChecking(true);
      setRevision((value) => value + 1);
      setTaskBusy(false);
    }
  }

  const visibleTasks = tasks?.filter((task) => !campaignFilter || task.campaignId === campaignFilter);

  return <ActivityList title="Nhiệm vụ được giao">
      {taskError && <p role="alert">{taskError}</p>}
      {!tasks && checking && <p role="status">Đang tải nhiệm vụ…</p>}
      {!checking && visibleTasks?.length === 0 && <p>Bạn chưa có nhiệm vụ được giao.</p>}
      {(taskError || visibleTasks?.some((task) => !task.responseAvailability || task.responseAvailability === "UNAVAILABLE")) &&
        <p><button type="button" disabled={taskBusy || checking} onClick={() => {
          setTaskError(""); setChecking(true); setRevision((value) => value + 1);
        }}>Tải lại</button></p>}
      {visibleTasks?.map((task) => {
        const canRespond = task.responseAvailability === "AVAILABLE";
        return <div key={task.assignmentId}><strong>{task.name}</strong>
        <StatusPill tone={statusTone(task.assignmentStatus)}>{statuses[task.assignmentStatus] ?? task.assignmentStatus}</StatusPill>
        {task.description && <span>{task.description}</span>}
        {task.startTime && <span>{task.startTime.slice(0, 5)}{task.endTime && " – " + task.endTime.slice(0, 5)}</span>}
        {task.volunteerNote && <span>{task.volunteerNote}</span>}
        {task.responseAvailability === "LOCKED" && <span>Chương trình đang chờ duyệt hoặc đã kết thúc. Bạn vẫn có thể xem nhiệm vụ.</span>}
        {task.responseAvailability === "CANCELLED" && <span>Hoạt động đã bị hủy.</span>}
        {(!task.responseAvailability || task.responseAvailability === "UNAVAILABLE") && <span>Chưa xác minh được quyền cập nhật nhiệm vụ.</span>}
        {canRespond && task.assignmentStatus === "ASSIGNED" && <button disabled={taskBusy || checking} onClick={() => void replyToTask(task.assignmentId, true)}>Nhận việc</button>}
        {canRespond && <button type="button" disabled={taskBusy || checking} aria-expanded={reporting === task.assignmentId}
          onClick={() => setReporting(reporting === task.assignmentId ? "" : task.assignmentId)}>Báo vướng mắc</button>}
        {canRespond && reporting === task.assignmentId && <form onSubmit={(event) => {
          event.preventDefault();
          void replyToTask(task.assignmentId, false, String(new FormData(event.currentTarget).get("note")));
        }}><label>Vướng mắc <input name="note" required maxLength={1000} /></label><button disabled={taskBusy || checking}>Gửi trưởng đội</button></form>}
        <Link href={`/chien-dich/${task.campaignId}`}>Mở chiến dịch</Link>
      </div>;
      })}
    </ActivityList>;
}
