"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { displayReceivingTime, type InKindPoint } from "@/features/campaigns/components/donation/inKind";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import InKindQrScanner from "./InKindQrScanner";
import css from "./CampaignDonationsTab.module.css";

type Target = { budgetItemId: string; name: string; unit: string };
type Receipt = { id: string; receivedAt: string; lines: { budgetItemId: string; quantity: number; pledgeId: string | null }[];
  reversesReceiptId: string | null; reversalReason: string | null; isReversed: boolean };
type Appointment = { id: string; budgetItemId: string; targetName: string; quantity: number; receivedQuantity: number;
  unit: string; status: string; scheduledAt: string | null; expiresAt: string | null };
const appointmentStatuses: Record<string, string> = {
  RESCHEDULE_REQUIRED: "Người ủng hộ cần chọn lịch mới", APPROVED: "Đang hẹn giao", RECEIVED: "Đã nhận đủ", CANCELLED: "Đã hủy", EXPIRED: "Hết hạn",
};

type ReceiptLine = { id: number; budgetItemId: string; quantity: string; pledgeId: string };

export default function InKindReceiptForm({ campaignId, targets, onReceived, allowReversal = true, readOnly = false,
  receivingHeld = false, selectedAppointment }: {
  campaignId: string; targets: Target[]; onReceived: () => void; allowReversal?: boolean; readOnly?: boolean; receivingHeld?: boolean;
  selectedAppointment?: { id: string };
}) {
  const canReceive = !readOnly && !receivingHeld;
  const { locale } = useLocale();
  const [point, setPoint] = useState<InKindPoint>();
  const [lines, setLines] = useState<ReceiptLine[]>([{ id: 0, budgetItemId: "", quantity: "", pledgeId: "" }]);
  const [code, setCode] = useState("");
  const [appointment, setAppointment] = useState<Appointment>();
  const [scanning, setScanning] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lookupRequest = useRef<AbortController>(undefined);
  const formSection = useRef<HTMLElement>(null);
  const lookupInput = useRef<HTMLInputElement>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reverseId, setReverseId] = useState("");
  const nextLine = useRef(1);
  const attempt = useRef<{ body: string; requestId: string }>(undefined);
  const adjustment = useRef<{ body: string; requestId: string }>(undefined);
  const endpoint = `/api/donations/campaigns/${campaignId}/in-kind`;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([api<InKindPoint>(`${endpoint}/point`, options), api<Receipt[]>(`${endpoint}/receipts`, options)])
      .then(([currentPoint, currentReceipts]) => { setPoint(currentPoint); setReceipts(currentReceipts); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => {
      controller.abort();
      lookupRequest.current?.abort();
    };
  }, [endpoint]);

  const addAppointmentLine = useCallback((row: Appointment) => {
    const line = { id: nextLine.current++, budgetItemId: row.budgetItemId, quantity: "", pledgeId: row.id };
    setLines((current) => {
      if (current.length >= 100 || current.some((item) => item.pledgeId === row.id)) return current;
      return current.length === 1 && !current[0].budgetItemId && !current[0].quantity ? [line] : [...current, line];
    });
  }, []);

  const lookup = useCallback(async (value: string, attach = false) => {
    lookupRequest.current?.abort();
    setLookupError("");
    setAppointment(undefined);
    const id = value.trim().toLowerCase();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
      setLookingUp(false);
      setLookupError("Mã lịch giao không hợp lệ.");
      return;
    }
    const controller = new AbortController();
    lookupRequest.current = controller;
    setLookingUp(true);
    try {
      const row = await api<Appointment>(endpoint + "/appointments/" + id, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setAppointment(row);
      if (attach && row.status === "APPROVED" && row.quantity > row.receivedQuantity &&
          (!row.expiresAt || Date.parse(row.expiresAt) > Date.now())) addAppointmentLine(row);
    } catch (reason) {
      if (!controller.signal.aborted) setLookupError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setLookingUp(false);
    }
  }, [endpoint, addAppointmentLine]);

  useEffect(() => {
    if (!selectedAppointment || !canReceive) return;
    setCode(selectedAppointment.id);
    void lookup(selectedAppointment.id, true);
    formSection.current?.scrollIntoView({ block: "start" });
    lookupInput.current?.focus({ preventScroll: true });
  }, [selectedAppointment, canReceive, lookup]);

  const onScan = useCallback((value: string) => {
    setScanning(false);
    setCode(value);
    void lookup(value);
  }, [lookup]);

  const onCameraFailure = useCallback(() => {
    setScanning(false);
    setLookupError("Không mở được camera. Bạn có thể nhập mã lịch giao.");
  }, []);

  const remaining = appointment ? Math.round((appointment.quantity - appointment.receivedQuantity) * 100) / 100 : 0;
  const linked = !!appointment && lines.some((line) => line.pledgeId === appointment.id);
  const receivable = appointment?.status === "APPROVED" && remaining > 0 &&
    (!appointment.expiresAt || Date.parse(appointment.expiresAt) > Date.now()) &&
    targets.some((target) => target.budgetItemId === appointment.budgetItemId);

  function addAppointment() {
    if (!appointment || !receivable || linked || lines.length >= 100) return;
    addAppointmentLine(appointment);
  }

  function update(id: number, field: "budgetItemId" | "quantity", value: string) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, [field]: value } : line));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point || busy) return;
    const payload = { pointId: point.id, lines: lines.map(line => ({ budgetItemId: line.budgetItemId,
      quantity: Number(line.quantity), pledgeId: line.pledgeId.trim() || null })) };
    const body = JSON.stringify(payload);
    if (attempt.current?.body !== body) attempt.current = { body, requestId: crypto.randomUUID() };
    setBusy(true); setError(""); setMessage("");
    try {
      const receipt = await api<Receipt>(`${endpoint}/receipts`, { method: "POST",
        body: JSON.stringify({ ...payload, requestId: attempt.current.requestId }) });
      setReceipts(current => [receipt, ...current.filter(item => item.id !== receipt.id)].slice(0, 20));
      setLines([{ id: nextLine.current++, budgetItemId: "", quantity: "", pledgeId: "" }]);
      attempt.current = undefined;
      setMessage(`Đã ghi nhận ${receipt.lines.length} dòng thực nhận.`);
      onReceived();
      if (appointment && receipt.lines.some((line) => line.pledgeId === appointment.id))
        void lookup(appointment.id);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reverseId || busy) return;
    const reason = String(new FormData(event.currentTarget).get("reason"));
    const body = JSON.stringify({ reverseId, reason });
    if (adjustment.current?.body !== body) adjustment.current = { body, requestId: crypto.randomUUID() };
    setBusy(true); setError(""); setMessage("");
    try {
      const receipt = await api<Receipt>(`${endpoint}/receipts/${reverseId}/reverse`, { method: "POST",
        body: JSON.stringify({ reason, requestId: adjustment.current.requestId }) });
      setReceipts((current) => [receipt, ...current.filter((item) => item.id !== receipt.id)
        .map((item) => item.id === reverseId ? { ...item, isReversed: true } : item)].slice(0, 20));
      setReverseId("");
      adjustment.current = undefined;
      setMessage("Đã điều chỉnh toàn bộ phiếu. Có thể lập phiếu mới với số thực nhận đúng.");
      onReceived();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <section ref={formSection} className={css.receiptSurface} aria-labelledby="receipt-heading">
    <header className={css.receiptHeading}>
      <div><h4 id="receipt-heading">{canReceive ? "Ghi nhận hiện vật theo lô" : "Phiếu tiếp nhận hiện vật"}</h4>{point && <p>{point.address}</p>}</div>
      {canReceive && <StatusPill tone="info">{lines.length} dòng đang nhập</StatusPill>}
    </header>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {canReceive && <><form className={css.filters} onSubmit={(event) => { event.preventDefault(); void lookup(code); }}>
      <label>Mã lịch giao<input ref={lookupInput} value={code} maxLength={36} onChange={(event) => {
        lookupRequest.current?.abort();
        setLookingUp(false); setAppointment(undefined); setLookupError(""); setCode(event.target.value);
      }} /></label>
      <button type="submit" disabled={!code.trim() || lookingUp || busy}>Tra cứu lịch giao</button>
      <button type="button" aria-expanded={scanning} disabled={busy} onClick={() => {
        setLookupError(""); setScanning(!scanning);
      }}>{scanning ? "Tắt camera" : "Quét mã lịch giao"}</button>
    </form>
    {scanning && <InKindQrScanner onRead={onScan} onFailure={onCameraFailure} />}
    {lookupError && <p role="alert">{lookupError}</p>}
    {lookingUp && <p role="status">Đang tra cứu lịch giao…</p>}
    {appointment && <div className={css.receiptHeading}>
      <div>
        <strong>{appointment.targetName}</strong>
        <p>{appointmentStatuses[appointment.status] ?? appointment.status} · {appointment.receivedQuantity}/{appointment.quantity} {appointment.unit}</p>
        <p>Còn lại {remaining} {appointment.unit}{appointment.scheduledAt &&
          " · " + displayReceivingTime(appointment.scheduledAt, point?.timezone, locale)}</p>
      </div>
      {receivable && <button type="button" disabled={linked || busy || lines.length >= 100}
        onClick={addAppointment}>{linked ? "Đã thêm vào phiếu" : "Thêm vào phiếu"}</button>}
    </div>}
    <form onSubmit={submit}>
      {lines.map(line => <div key={line.id} className={`${css.filters} ${css.receiptLine}`}>
        <label>Hạng mục<select required disabled={!!line.pledgeId} value={line.budgetItemId} onChange={event => update(line.id, "budgetItemId", event.target.value)}>
          <option value="">Chọn hạng mục</option>
          {targets.map(target => <option key={target.budgetItemId} value={target.budgetItemId}>{target.name} · {target.unit}</option>)}
        </select></label>
        <label>Số thực nhận<input required type="number" min="0.01" step="0.01" value={line.quantity} onChange={event => update(line.id, "quantity", event.target.value)} /></label>
        {line.pledgeId && <label>Mã lịch giao<input readOnly value={line.pledgeId} /></label>}
        {(lines.length > 1 || line.pledgeId) && <button type="button" disabled={busy} onClick={() => setLines(current =>
          current.length === 1 ? [{ id: nextLine.current++, budgetItemId: "", quantity: "", pledgeId: "" }] :
            current.filter(item => item.id !== line.id))}>Bỏ dòng</button>}
      </div>)}
      <div className={css.filters}>
        <button type="button" disabled={busy || lines.length >= 100} onClick={() => setLines(current => [...current,
          { id: nextLine.current++, budgetItemId: "", quantity: "", pledgeId: "" }])}>Thêm dòng</button>
        <button type="submit" disabled={busy || !point}>Ghi nhận lô</button>
      </div>
    </form></>}
    {!!receipts.length && <details className={css.receiptArchive}><summary>Phiếu tiếp nhận gần đây</summary><ul>
      {receipts.map(item => <li key={item.id}>
        <div className={css.receiptHeading}><strong>{new Date(item.receivedAt).toLocaleString("vi-VN")} · {item.lines.length} dòng</strong>
          <StatusPill tone={item.reversesReceiptId || item.isReversed ? "warning" : "positive"}>
            {item.reversesReceiptId ? "Phiếu điều chỉnh" : item.isReversed ? "Đã điều chỉnh" : "Đã ghi nhận"}
          </StatusPill></div>
        <code>{item.id}</code>
        {item.reversesReceiptId && <p>Điều chỉnh phiếu {item.reversesReceiptId} · {item.reversalReason}</p>}
        {!readOnly && allowReversal && !item.isReversed && !item.reversesReceiptId && <button type="button" disabled={busy}
          onClick={() => setReverseId(reverseId === item.id ? "" : item.id)}>Điều chỉnh</button>}
        {!readOnly && reverseId === item.id && <form onSubmit={reverse}><label>Lý do điều chỉnh toàn bộ phiếu
          <input name="reason" minLength={5} maxLength={1000} required /></label>
          <button disabled={busy}>Lưu điều chỉnh</button></form>}
      </li>)}
    </ul></details>}
  </section>;
}
