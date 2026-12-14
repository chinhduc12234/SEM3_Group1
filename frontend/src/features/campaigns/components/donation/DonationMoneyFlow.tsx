import { useEffect, useState, type FormEventHandler } from "react";
import type { PublicCampaignPlan } from "../../types/campaigns";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import css from "./DonationPanel.module.css";
import { money, type Donation } from "./donationTypes";

const steps = ["Chọn khoản", "Thanh toán QR", "Hoàn tất"];
const amounts = [100_000, 200_000, 500_000];

export function DonationSteps({ current }: { current: number }) {
  return <ol className={css.steps} aria-label="Tiến độ ủng hộ">
    {steps.map((label, index) => {
      const done = index < current;
      return <li key={label} aria-current={index === current ? "step" : undefined} data-done={done}>
        <span aria-hidden="true">{done ? "✓" : index + 1}</span>{label}
      </li>;
    })}
  </ol>;
}

export function MoneyGiftForm({ targets, targetId, amount, publicName, busy, onTarget, onAmount, onPublicName, onSubmit }: {
  targets: NonNullable<PublicCampaignPlan["fundingTargets"]>;
  targetId: string;
  amount: string;
  publicName: boolean;
  busy: boolean;
  onTarget: (value: string) => void;
  onAmount: (value: string) => void;
  onPublicName: (value: boolean) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  return <form className={css.form} onSubmit={onSubmit}>
    <h3>Chọn khoản ủng hộ</h3>
    <label>Khoản bạn muốn ủng hộ
      <select required value={targetId} onChange={(event) => onTarget(event.target.value)}>
        {targets.map((target) => <option key={target.id} value={target.id} data-public-translation="">{target.name}</option>)}
      </select>
    </label>
    <fieldset className={css.presets}>
      <legend>Chọn nhanh số tiền</legend>
      <div>
        {amounts.map((preset) => <button type="button" className={css.preset} key={preset} disabled={busy}
          aria-pressed={Number(amount) === preset} onClick={() => onAmount(String(preset))}>{money(preset)}</button>)}
      </div>
    </fieldset>
    <label>Số tiền ủng hộ
      <span className={css.amountField}>
        <input required type="number" inputMode="numeric" min={1} max={1_000_000_000_000_000} step={1}
          aria-describedby="donation-currency" value={amount} onChange={(event) => onAmount(event.target.value)} />
        <span id="donation-currency">VND</span>
      </span>
    </label>
    <label className={css.checkbox}>
      <input type="checkbox" checked={publicName} onChange={(event) => onPublicName(event.target.checked)} />
      Hiện tên của tôi trong kê khai công khai
    </label>
    <button type="submit" className={css.primary} disabled={busy || !targetId}>
      {busy ? "Đang tạo khoản ủng hộ…" : "Tiếp tục ủng hộ"} <span aria-hidden="true">→</span>
    </button>
  </form>;
}

export function QrPayment({ donation, paymentCode, secondsLeft, busy, issuing, onConfirm, onNewQr }: {
  donation: Donation;
  paymentCode: string;
  secondsLeft: number;
  busy: boolean;
  issuing: boolean;
  onConfirm: () => void;
  onNewQr: () => void;
}) {
  const [qrImage, setQrImage] = useState("");
  useEffect(() => {
    let active = true;
    setQrImage("");
    if (paymentCode) import("qrcode").then(({ toDataURL }) => toDataURL(paymentCode, {
      width: 320, margin: 2, errorCorrectionLevel: "M", color: { dark: "#103e36", light: "#ffffff" },
    })).then((image) => { if (active) setQrImage(image); })
      .catch(() => { if (active) setQrImage(""); });
    return () => { active = false; };
  }, [paymentCode]);

  return <section className={css.payment} aria-label="Thanh toán bằng mã QR">
    <div className={css.paymentSummary}>
      <div><p>{donation.campaignTitle}</p><p>{donation.targetName}</p><strong>{money(donation.amount)}</strong></div>
      <StatusPill tone={secondsLeft > 0 ? "warning" : "neutral"}>{secondsLeft > 0 ? "Đang chờ thanh toán" : "Mã QR đã hết hạn"}</StatusPill>
      <p className={css.reference}>Mã giao dịch <code>{donation.reference}</code></p>
    </div>
    <div className={css.qrLayout}>
      <div className={css.qrColumn}>
        <div className={css.qrCard}>
          <span className={css.qrGlow} aria-hidden="true" />
          <h3>Quét mã QR thanh toán</h3>
          {qrImage ? <img className={css.qrImage} src={qrImage} alt="Mã QR thanh toán Give-AID" />
            : <div className={css.qrPlaceholder} role="status">{paymentCode ? "Đang tạo mã QR…" : "Chưa có mã QR"}</div>}
          <p className={css.qrTimer} role="timer">
            {secondsLeft > 0 ? <>Mã hết hạn sau <strong>{Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:{(secondsLeft % 60).toString().padStart(2, "0")}</strong></>
              : "Tạo mã mới để tiếp tục thanh toán."}
          </p>
        </div>
      </div>
      <div className={css.qrInstructions}>
        <span className={css.qrStep}><span>1</span>Mở ứng dụng ngân hàng hoặc ví điện tử</span>
        <span className={css.qrStep}><span>2</span>Quét mã QR để kiểm tra thông tin thanh toán</span>
        <span className={css.qrStep}><span>3</span>Quay lại đây và xác nhận đã thanh toán</span>
        <p>Chỉ xác nhận sau khi bạn đã hoàn tất thanh toán theo hướng dẫn của đơn vị thanh toán.</p>
        {secondsLeft > 0 && <button type="button" className={css.primary} disabled={busy || issuing || !qrImage} onClick={onConfirm}>
          {busy ? <><span className={css.spinner} aria-hidden="true" />Đang xác nhận…</> : "Xác nhận thanh toán"}
        </button>}
        {secondsLeft <= 0 && <button type="button" className={css.primary} disabled={busy || issuing} onClick={onNewQr}>
          {issuing ? "Đang tạo mã…" : "Tạo mã QR mới"}
        </button>}
      </div>
    </div>
  </section>;
}

export function MoneyReceipt({ donation, onRestart, onVolunteer, onClose }: {
  donation: Donation;
  onRestart: () => void;
  onVolunteer: () => void;
  onClose: () => void;
}) {
  return <section className={css.receipt}>
    <header className={css.successIntro} role="status">
      <span className={css.successBadge} aria-hidden="true">✓</span>
      <h2 id="donation-title">Đã ghi nhận ủng hộ</h2>
      <p className={css.successThanks}>Cảm ơn bạn đã chung tay!</p>
      <div className={css.receiptAmountBlock}>
        <span>Số tiền đã xác nhận</span>
        <strong>{money(donation.amount)}</strong>
      </div>
    </header>
    <dl className={css.receiptDetails}>
      <div><dt>Chiến dịch</dt><dd>{donation.campaignTitle}</dd></div>
      <div><dt>Khoản ủng hộ</dt><dd>{donation.targetName}</dd></div>
      <div><dt>Mã giao dịch</dt><dd><code>{donation.reference}</code></dd></div>
    </dl>
    <footer className={css.receiptFooter}>
      <button type="button" className={css.primary} onClick={onClose}>Đóng</button>
      <div className={css.actions}>
        <button type="button" className={css.secondary} onClick={onRestart}>Tạo khoản ủng hộ khác</button>
        <button type="button" className={css.secondary} onClick={onVolunteer}>Đăng ký tình nguyện</button>
      </div>
    </footer>
  </section>;
}
