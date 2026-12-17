"use client";

import { toast } from "@/shared/ui/feedback";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import TeamEvidence from "./TeamEvidence";
import base from "./CampaignReadinessScreen.module.css";
import styles from "./CampaignExecutionScreen.module.css";

type Slot = { activityId: string; title: string; date: string | null; start: string | null; end: string | null; location: string };
type Option = { id: string; title: string; start: string | null; end: string | null; location: string };
type Change = { id: string; kind: "RESCHEDULE" | "CANCEL"; before: Slot; after: Slot | null;
  reason: string; status: "PENDING" | "APPROVED" | "REJECTED"; affectedGroups?: string[] | null;
  teamId?: string; evidenceId?: string };
type ChangeView = { version: string; canDecide: boolean; items: Change[] };

const status = { PENDING: "Chờ xác nhận", APPROVED: "Đã duyệt", REJECTED: "Đã từ chối" };
const tone = { PENDING: "warning", APPROVED: "positive", REJECTED: "neutral" } as const;
const slotText = (slot: Slot) => [slot.date, [slot.start?.slice(0, 5), slot.end?.slice(0, 5)].filter(Boolean).join(" – "), slot.location]
  .filter(Boolean).join(" · ");

export default function ExecutionChangesPanel({ path, campaignVersion, options, onChange }: {
  path: string; campaignVersion: string; options: Option[]; onChange: () => void;
}) {
  const { t } = useLocale();
  const [view, setView] = useState<ChangeView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState("");
  const [kind, setKind] = useState<"RESCHEDULE" | "CANCEL">("RESCHEDULE");
  const [open, setOpen] = useState(false);
  const available = options.filter((option) => !view?.items.some(item => item.before.activityId === option.id && item.status === "PENDING"));
  const selected = available.find((item) => item.id === selection) ?? available[0];

  useEffect(() => {
    const controller = new AbortController();
    api<ChangeView>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setView(data);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [path, campaignVersion, revision]);

  async function send(body: object, decision = false) {
    if (!view || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<ChangeView>(path + (decision ? "/decision" : ""), {
        method: "POST", body: JSON.stringify({ version: view.version, ...body }),
      });
      setView(data);
      if (!decision) setOpen(false);
      toast.success(t(decision ? "Đã lưu quyết định." : "Đã gửi đề xuất thay đổi."));
      onChange();
    } catch (failure) {
      setError((failure as Error).message);
      setRevision((current) => current + 1);
    } finally { setBusy(false); }
  }

  function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const values = new FormData(event.currentTarget);
    const time = (name: string) => {
      const value = String(values.get(name) ?? "");
      return value.length === 5 ? value + ":00" : value;
    };
    void send({ activityId: selected.id, kind, reason: values.get("reason"),
      ...(kind === "RESCHEDULE" && { start: time("start"), end: time("end"), location: values.get("location") }) });
  }

  return <section className={base.panel} aria-labelledby="execution-changes">
    <header className={styles.progressHeader}>
      <h2 id="execution-changes">{t("Thay đổi trong ngày")}</h2>
      <div className={base.actions}>
      {!!available.length && <button type="button" className="secondary" disabled={!view || busy}
        aria-expanded={open} onClick={() => setOpen(!open)}>{t("Đề xuất thay đổi")}</button>}
      <button type="button" className="quiet" disabled={busy} onClick={() => {
        setError(""); setRevision((current) => current + 1);
      }}>{t("Tải lại")}</button>
      </div>
    </header>
    {error && <p role="alert" className="notice error">{t(error)}</p>}
    {!view && !error && <p role="status">{t("Đang tải thay đổi…")}</p>}
    {open && selected && <form className={`${styles.editor} ${styles.actionForm}`} onSubmit={propose}>
      <h3>{t("Đề xuất thay đổi")}</h3>
      <p>{t("Lịch chỉ cập nhật sau khi Quản lý chiến dịch duyệt đề xuất.")}</p>
      <label>{t("Hoạt động")}
        <select value={selected.id} onChange={(event) => setSelection(event.target.value)}>
          {available.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select>
      </label>
      <label>{t("Hình thức thay đổi")}
        <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="RESCHEDULE">{t("Đổi giờ hoặc địa điểm")}</option>
          <option value="CANCEL">{t("Hủy hoạt động")}</option>
        </select>
      </label>
      {kind === "RESCHEDULE" && <div className={styles.changeTimes} key={selected.id}>
        <label>{t("Giờ bắt đầu")}<input type="time" name="start" defaultValue={selected.start?.slice(0, 5)} required /></label>
        <label>{t("Giờ kết thúc")}<input type="time" name="end" defaultValue={selected.end?.slice(0, 5)} required /></label>
        <label>{t("Địa điểm")}<input type="text" name="location" defaultValue={selected.location} maxLength={400} required /></label>
      </div>}
      <label>{t("Lý do thay đổi")}<textarea name="reason" minLength={5} maxLength={1000} required /></label>
      <div className={base.actions}><button type="submit" className="primary" disabled={busy}>{t("Gửi đề xuất")}</button></div>
    </form>}
    {view?.items.length === 0 && <p>{t("Chưa có đề xuất thay đổi.")}</p>}
    {!!view?.items.length && <ol className={styles.list}>
      {[...view.items].sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING")).map((change) =>
        <li className={styles.activity} key={change.id}>
          <header><h3>{change.before.title}</h3><StatusPill tone={tone[change.status]}>{t(status[change.status])}</StatusPill></header>
          <dl className={base.comparison}>
            <div><dt>{t("Lịch trước thay đổi")}</dt><dd>{slotText(change.before)}</dd></div>
            <div><dt>{t("Đề xuất")}</dt><dd>{change.after ? slotText(change.after) : t("Hủy hoạt động")}</dd></div>
          </dl>
          <p><strong>{t("Lý do thay đổi")}</strong> · {change.reason}</p>
          {change.teamId && change.evidenceId && <TeamEvidence path={path.replace(/\/execution\/changes$/, "/team-execution") +
            `/teams/${change.teamId}/activities/${change.before.activityId}/evidence/${change.evidenceId}`} />}
          {!!change.affectedGroups?.length && <p><strong>{t("Đội và nhóm bị ảnh hưởng")}</strong> · {change.affectedGroups.join(", ")}</p>}
          {change.status === "PENDING" && view.canDecide && <div className={base.actions}>
            <button type="button" className="primary" disabled={busy} onClick={() => void send({ changeId: change.id, approve: true }, true)}>{t("Xác nhận thay đổi")}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => void send({ changeId: change.id, approve: false }, true)}>{t("Từ chối")}</button>
          </div>}
        </li>)}
    </ol>}
  </section>;
}
