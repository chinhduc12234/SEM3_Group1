"use client";

import { toast } from "@/shared/ui/feedback";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import type { Campaign } from "../../types/campaigns";
import type { DonationSummary } from "./donationTypes";
import { appointmentTime, defaultReceivingTimezone, displayReceivingTime, type InKindAppointment, type InKindPoint } from "./inKind";
import InKindAppointmentCode from "./InKindAppointmentCode";
import css from "./DonationPanel.module.css";
import layout from "./InKindDonationPanel.module.css";

export default function InKindDonationPanel({ campaign }: { campaign: Campaign }) {
  const { user, loading } = useAuth();
  const { locale, t } = useLocale();
  const [point, setPoint] = useState<InKindPoint>();
  const [targets, setTargets] = useState<DonationSummary["inKindTargets"]>();
  const [operationalWritesClosed, setOperationalWritesClosed] = useState(false);
  const [mode, setMode] = useState<"schedule" | "walk-in">("schedule");
  const [selection, setSelection] = useState("");
  const [date, setDate] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [result, setResult] = useState<{ accountId: string; appointment: InKindAppointment }>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const timezone = point?.timezone ?? defaultReceivingTimezone;
  const accountId = user?.id;
  const receipt = result?.accountId === accountId ? result?.appointment : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    api<InKindPoint>(`/api/donations/campaigns/${campaign.id}/in-kind/point`, options)
      .then(setPoint).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    api<DonationSummary>(`/api/donations/campaigns/${campaign.id}/summary`, options)
      .then((summary) => {
        if (!controller.signal.aborted) {
          setTargets(summary.inKindTargets);
          setOperationalWritesClosed(!!summary.operationalWritesClosed);
        }
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [campaign.id, revision]);

  const available = (targets ?? []).filter((target) => !target.isComplete && target.availableToSchedule >= 1);
  const target = available.find((item) => item.budgetItemId === selection) ?? available[0];

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountId || !point || !target || busy || operationalWritesClosed) return;
    setBusy(true);
    setError("");
    try {
      const appointment = await api<InKindAppointment>("/api/donations/in-kind/appointments", {
        method: "POST",
        body: JSON.stringify({ campaignId: campaign.id, budgetItemId: target.budgetItemId, pointId: point.id,
          scheduledAt: appointmentTime(date, timezone), quantity: Number(quantity) }),
      });
      setResult({ accountId, appointment });
      toast.success("Đã đặt lịch giao hiện vật.");
      window.dispatchEvent(new Event("giveaid-notifications-changed"));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  const login = "/login?" + new URLSearchParams({ returnTo: `/chien-dich/${campaign.id}?tham-gia=hien-vat` });
  return <section className={`${css.panel} ${layout.panel}`} aria-labelledby="in-kind-title">
    <header className={css.intro}><h2 id="in-kind-title">Ủng hộ hiện vật</h2></header>
    <div className={layout.body}>
      {point && <section className={layout.point}>
        <h3>Điểm tiếp nhận</h3>
        <strong data-public-translation="">{point.address}</strong>
        {(point.receivingHours || point.contact) && <div className={layout.pointDetails}>
          {point.receivingHours && <p>{point.receivingHours}</p>}
          {point.contact && <p translate="no">{point.contact}</p>}
        </div>}
      </section>}
      {operationalWritesClosed ? <p role="status">Chương trình đã ngừng tiếp nhận ủng hộ.</p> : <div className={layout.methods}>
        <button type="button" className={css.secondary} aria-pressed={mode === "schedule"} onClick={() => setMode("schedule")}>Đặt lịch giao</button>
        <button type="button" className={css.secondary} aria-pressed={mode === "walk-in"} onClick={() => setMode("walk-in")}>Mang đến trực tiếp</button>
      </div>}
      {!error && (!point || !targets) && <p role="status">Đang tải thông tin ủng hộ…</p>}
      {error && <div role="alert" className={css.error}>{t(error)}
        {(!point || !targets) && <button type="button" onClick={() => { setError(""); setRevision((value) => value + 1); }}>Tải lại</button>}
      </div>}
      {mode === "walk-in" && <div className={layout.walkIn}>
        {!operationalWritesClosed && <p>Mang hiện vật đến trong giờ tiếp nhận để nhân viên lập phiếu tại chỗ.</p>}
        {!!targets?.length && <ul>{targets.map((item) =>
          <li key={item.budgetItemId}>
            <strong>{item.name}</strong><span>{item.receivedQuantity}/{item.targetQuantity} {item.unit}</span>
          </li>)}</ul>}
      </div>}
      {mode === "schedule" && receipt && <div className={css.receipt}>
        <p role="status">Đã đặt lịch giao hiện vật.</p>
        <p>{receipt.targetName} · {receipt.quantity} {receipt.unit}{receipt.scheduledAt &&
          " · " + displayReceivingTime(receipt.scheduledAt, timezone, locale)}</p>
        <InKindAppointmentCode id={receipt.id} />
        <Link href={`/account/payments?pledge=${receipt.id}`}>Xem trong Ủng hộ của tôi</Link>
      </div>}
      {!operationalWritesClosed && mode === "schedule" && !receipt && point && targets && (
        !target ? <p role="status">Hiện không còn hạng mục có thể đặt lịch.</p> :
        loading ? <p role="status">Đang kiểm tra trạng thái đăng nhập…</p> :
        !user ? <Link className={css.primary} href={login}>Đăng nhập để đặt lịch</Link> :
        <form className={css.form} onSubmit={schedule} aria-busy={busy}>
          <label>Hạng mục
            <select disabled={busy} value={target.budgetItemId} onChange={(event) => setSelection(event.target.value)}>
              {available.map((item) => <option key={item.budgetItemId} value={item.budgetItemId}>
                {item.name} · {item.availableToSchedule} {item.unit}
              </option>)}
            </select>
          </label>
          <div className={layout.deliveryFields}>
            <label>Số lượng ({target.unit})<input type="number" required min="1" max={Math.min(1000000, target.availableToSchedule)}
              step="0.01" value={quantity} disabled={busy} onChange={(event) => setQuantity(event.target.value)} /></label>
            <label>Ngày giờ giao
              <input type="datetime-local" required disabled={busy} value={date}
                aria-describedby="in-kind-timezone"
                min={point.opensOn ? point.opensOn + "T00:00" : undefined}
                max={point.closesOn ? point.closesOn + "T23:59" : undefined}
                onChange={(event) => setDate(event.target.value)} />
            </label>
            <small id="in-kind-timezone" className={layout.timezone}>Múi giờ điểm tiếp nhận <span translate="no">{timezone}</span></small>
          </div>
          <button type="submit" className={css.primary} disabled={busy}>Xác nhận đặt lịch</button>
        </form>)}
    </div>
  </section>;
}
