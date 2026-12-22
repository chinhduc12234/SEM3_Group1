"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import type { Campaign } from "../../types/campaigns";
import css from "./DonationPanel.module.css";
import CampaignDonationDisclosure from "./CampaignDonationDisclosure";
import { DonationBankDetails, DonationMoneyImpact } from "./DonationImpact";
import { DonationSteps, MoneyGiftForm, MoneyReceipt, QrPayment } from "./DonationMoneyFlow";
import type { Donation, DonationSummary } from "./donationTypes";

function sandboxQrToken(paymentCode: string) {
  const url = new URL(paymentCode, window.location.origin);
  if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/api/donations/sandbox/qr/checkout")
    throw new Error("Mã QR thanh toán không hợp lệ.");
  const token = url.hash.slice(1);
  if (!/^[a-f0-9]{32}\.\d{1,12}\.[A-F0-9]{64}$/.test(token))
    throw new Error("Mã QR thanh toán không hợp lệ.");
  return token;
}

export default function DonationPanel({ campaign, resumeId, onVolunteer, onClose, onProgressChanged }: {
  campaign: Campaign; resumeId?: string; onVolunteer: () => void; onClose: () => void; onProgressChanged?: () => void;
}) {
  const { user, loading } = useAuth();
  const targets = campaign.publicPlan?.fundingTargets;
  const [summary, setSummary] = useState<DonationSummary>();
  const [summaryError, setSummaryError] = useState("");
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [targetId, setTargetId] = useState("");
  const [amount, setAmount] = useState("500000");
  const [publishDonorName, setPublishDonorName] = useState(false);
  const [resumeChecked, setResumeChecked] = useState(false);
  const [donation, setDonation] = useState<Donation>();
  const createRequest = useRef<{ body: string; id: string }>(undefined);
  const [paymentCode, setPaymentCode] = useState("");
  const [qrExpiresAt, setQrExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [issuingQr, setIssuingQr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [focusVersion, setFocusVersion] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const workflow = useRef<HTMLElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const accountId = user?.id;

  useEffect(() => {
    if (!focusVersion || !panel.current?.getClientRects().length) return;
    workflow.current?.focus({ preventScroll: true });
    panel.current.closest("[data-participation-scroll]")?.scrollTo({ top: 0 });
  }, [focusVersion]);

  useEffect(() => {
    if (error) feedback.current?.focus();
  }, [error]);

  useEffect(() => {
    setDonation(undefined);
    setPaymentCode("");
    setQrExpiresAt(0);
    createRequest.current = undefined;
    setResumeChecked(false);
    if (!accountId || !resumeId) return;
    const controller = new AbortController();
    api<Donation>(`/api/donations/${resumeId}`, { signal: controller.signal }).then(async (value) => {
      if (controller.signal.aborted || value.campaignId !== campaign.id) return;
      setDonation(value);
      if (["PENDING", "OTP_PENDING"].includes(value.status)) await issueQr(value.id);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setResumeChecked(true); });
    return () => controller.abort();
  }, [accountId, campaign.id, resumeId]);

  useEffect(() => {
    if (!donation || !["PENDING", "OTP_PENDING"].includes(donation.status)) return;
    const timeout = window.setTimeout(() => {
      setDonation((current) => current?.id === donation.id && current.status !== "CONFIRMED"
        ? { ...current, status: "EXPIRED" } : current);
      setPaymentCode("");
      setQrExpiresAt(0);
    }, Math.max(0, new Date(donation.expiresAt).getTime() - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [donation]);

  useEffect(() => {
    if (!donation || !["PENDING", "OTP_PENDING"].includes(donation.status)) return;
    let active = true;
    let timer = 0;
    const poll = async () => {
      try {
        const latest = await api<Donation>(`/api/donations/${donation.id}`);
        if (!active) return;
        if (latest.status === "CONFIRMED" || latest.status === "EXPIRED") {
          setDonation(latest);
          setPaymentCode("");
          setQrExpiresAt(0);
          if (latest.status === "CONFIRMED") {
            refreshProgress();
            onProgressChanged?.();
            window.dispatchEvent(new Event("giveaid-notifications-changed"));
          }
          return;
        }
      } catch { /* Keep the QR visible and retry on the next interval. */ }
      if (active) timer = window.setTimeout(() => void poll(), 3_000);
    };
    timer = window.setTimeout(() => void poll(), 3_000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [donation?.id, donation?.status]);

  useEffect(() => {
    if (!qrExpiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [qrExpiresAt]);

  useEffect(() => {
    const controller = new AbortController();
    api<DonationSummary>(`/api/donations/campaigns/${campaign.id}/summary`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setSummary(result); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setSummaryError(failure.message); });
    return () => controller.abort();
  }, [campaign.id, summaryRevision]);

  useEffect(() => {
    if (summary) {
      const openTargets = (targets ?? []).filter((target) =>
        !summary.targets.find((progress) => progress.budgetItemId === target.id)?.isComplete);
      setTargetId((current) => openTargets.some((target) => target.id === current) ? current : openTargets[0]?.id ?? "");
    } else if (targets?.length) {
      setTargetId((current) => current || targets[0].id);
    }
  }, [targets, summary]);

  function refreshProgress() {
    setSummaryError("");
    setSummaryRevision((value) => value + 1);
    setFocusVersion((value) => value + 1);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || busy) return;
    setBusy(true);
    setError("");
    try {
      const input = { campaignId: campaign.id, budgetItemId: targetId, amount: Number(amount), publishDonorName };
      const body = JSON.stringify(input);
      if (createRequest.current?.body !== body) createRequest.current = { body, id: crypto.randomUUID() };
      const created = await api<Donation>("/api/donations", {
        method: "POST", body: JSON.stringify({ ...input, requestId: createRequest.current.id }),
      });
      createRequest.current = undefined;
      setDonation(created);
      await issueQr(created.id);
      setFocusVersion((value) => value + 1);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function issueQr(donationId: string) {
    setIssuingQr(true);
    setError("");
    try {
      const checkout = await api<{ paymentCode: string; validForSeconds: number }>(`/api/donations/${donationId}/sandbox/qr`, {
        method: "POST", body: "{}",
      });
      setPaymentCode(checkout.paymentCode);
      setQrExpiresAt(Date.now() + checkout.validForSeconds * 1_000);
      setNow(Date.now());
    } catch (failure) { setError((failure as Error).message); }
    finally { setIssuingQr(false); }
  }

  async function confirmPayment() {
    if (!donation || !paymentCode || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ confirmed: boolean }>("/api/donations/sandbox/qr/scan", {
        method: "POST", body: JSON.stringify({ token: sandboxQrToken(paymentCode) }),
      });
      if (!result.confirmed) throw new Error("Chưa ghi nhận được xác nhận.");
      const confirmed = await api<Donation>(`/api/donations/${donation.id}`);
      setDonation(confirmed);
      setPaymentCode("");
      setQrExpiresAt(0);
      refreshProgress();
      onProgressChanged?.();
      window.dispatchEvent(new Event("giveaid-notifications-changed"));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  const bank = campaign.publicPlan?.receiving?.bank;
  const resumeQuery = resumeId ? `&donation=${resumeId}` : "";
  const loginPath = `/login?${new URLSearchParams({ returnTo: `/chien-dich/${campaign.id}?tham-gia=ung-ho${resumeQuery}` })}`;
  const openMoneyTargets = (targets ?? []).filter((target) => !summary?.targets.find((progress) => progress.budgetItemId === target.id)?.isComplete);
  const canStart = !!summary && !summary.isClosed && (summary.moneyAvailability ?? "OPEN") === "OPEN" && openMoneyTargets.length > 0;
  const hasContext = !!summary || !!bank;
  const resuming = !!accountId && !!resumeId && !resumeChecked;

  function restartMoney() {
    setDonation(undefined);
    setPaymentCode("");
    setQrExpiresAt(0);
    setError("");
    setFocusVersion((value) => value + 1);
  }

  const confirmed = donation?.status === "CONFIRMED";

  return (
    <section className={css.panel} ref={panel} aria-labelledby="donation-title">
      {!confirmed && <header className={css.intro}>
        <h2 id="donation-title">Ủng hộ tài chính</h2>
        <p>{summary?.moneyAvailability === "UNAVAILABLE"
          ? "Thanh toán tài chính hiện chưa khả dụng. Bạn có thể ủng hộ hiện vật hoặc đăng ký tình nguyện."
          : "Chọn khoản cần hỗ trợ để xem các lựa chọn thanh toán."}</p>
      </header>}
      {summaryError && <div className={css.summaryError} role="status">
        <div><strong>Chưa tải được tiến độ ủng hộ</strong><p>{summaryError}</p></div>
        <button type="button" className={css.secondary} onClick={() => {
          setSummaryError("");
          setSummaryRevision((value) => value + 1);
        }}>Tải lại</button>
      </div>}
      {!confirmed && !summary && !summaryError && <p className={css.loading} role="status">Đang tải thông tin ủng hộ…</p>}

      <div className={css.layout} data-context={hasContext} data-confirmed={confirmed}>
        <section className={css.workflow} ref={workflow} tabIndex={-1} aria-label="Thao tác ủng hộ tài chính" aria-busy={busy}>
          {error && <p ref={feedback} tabIndex={-1} className={css.error} role="alert">{error}</p>}
          {resuming && <p role="status">Đang mở giao dịch của bạn…</p>}

          {summary?.isClosed && !donation && !resuming && <section className={css.empty} role="status">
            <h3>Đã đạt mục tiêu ủng hộ</h3>
            <p>Chiến dịch đã dừng nhận thêm khoản ủng hộ.</p>
          </section>}

          {!resuming && !confirmed && (canStart || donation) && donation?.status !== "EXPIRED" &&
            <DonationSteps current={donation ? 1 : 0} />}

          {canStart && loading && <p role="status">Đang kiểm tra trạng thái đăng nhập…</p>}
          {!donation && canStart && !user && !loading && <section className={css.empty}>
            <h3>Đăng nhập để ủng hộ</h3>
            <p>Bạn có thể theo dõi khoản ủng hộ và nhận thông báo xác nhận trong tài khoản.</p>
            <Link className={css.primary} href={loginPath}>Đăng nhập <span aria-hidden="true">→</span></Link>
          </section>}

          {canStart && user && !donation && !resuming &&
            <MoneyGiftForm targets={openMoneyTargets} targetId={targetId} amount={amount}
              publicName={publishDonorName} busy={busy} onTarget={setTargetId} onAmount={setAmount}
              onPublicName={setPublishDonorName} onSubmit={create} />}

          {donation && ["PENDING", "OTP_PENDING"].includes(donation.status) &&
            <QrPayment donation={donation} paymentCode={paymentCode} secondsLeft={Math.max(0, Math.ceil((qrExpiresAt - now) / 1_000))}
              busy={busy} issuing={issuingQr} onConfirm={() => void confirmPayment()}
              onNewQr={() => void issueQr(donation.id)} />}

          {donation?.status === "CONFIRMED" &&
            <MoneyReceipt donation={donation} onRestart={restartMoney} onVolunteer={onVolunteer} onClose={onClose} />}

          {donation?.status === "EXPIRED" && <section className={css.empty} role="status">
            <h3>Đã hết thời gian xác nhận</h3>
            <p>Giao dịch <code>{donation.reference}</code> đã hết hạn.</p>
            <button type="button" className={css.primary} onClick={restartMoney}>Tạo khoản ủng hộ mới</button>
          </section>}

          {summary && !summary.isClosed && !canStart && !donation && !resuming && (
            <section className={css.empty} role="status">
              <h3>{summary.moneyAvailability === "SCHEDULED" ? "Chưa đến ngày mở ủng hộ tài chính" : "Hiện chưa nhận ủng hộ tài chính"}</h3>
              <p>{!targets?.length ? "Chiến dịch chưa công bố mục tiêu theo từng khoản chi."
                : !openMoneyTargets.length ? "Các mục tiêu theo từng khoản đã đủ."
                : "Bạn có thể theo dõi tiến độ của chiến dịch."}</p>
            </section>
          )}
        </section>

        {hasContext && <div className={css.context}>
          {summary && <DonationMoneyImpact summary={summary} />}
          {summary && <CampaignDonationDisclosure campaignId={campaign.id} revision={summaryRevision} />}
          {bank && <DonationBankDetails bank={bank} campaignId={campaign.id} />}
        </div>}
      </div>
    </section>
  );
}
