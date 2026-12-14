"use client";

import { useEffect, useRef, useState } from "react";
import type { Campaign } from "../types/campaigns";
import DonationPanel from "./donation/DonationPanel";
import InKindDonationPanel from "./donation/InKindDonationPanel";
import VolunteerRegistrationWizard from "./volunteer/VolunteerRegistrationWizard";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import css from "./CampaignParticipationOptions.module.css";

type Option = "volunteer" | "donation" | "in-kind";

export default function CampaignParticipationOptions({ campaign, onProgressChanged }: { campaign: Campaign; onProgressChanged?: () => void }) {
  const [active, setActive] = useState<Option | null>(null);
  const [opened, setOpened] = useState<Partial<Record<Option, true>>>({});
  const [resumeDonationId, setResumeDonationId] = useState<string>();
  const volunteerChoice = useRef<HTMLButtonElement>(null);
  const inKindChoice = useRef<HTMLButtonElement>(null);
  const acceptsInKind = !!campaign.publicPlan?.receiving?.goods && !!campaign.publicPlan.inKindTargets?.length;
  const donationChoice = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const pressedBackdrop = useRef(false);

  function choose(option: Option) {
    if (!active) {
      returnFocus.current = (option === "volunteer" ? volunteerChoice : option === "in-kind" ? inKindChoice : donationChoice).current;
    }
    setOpened((current) => ({ ...current, [option]: true }));
    setActive(option);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tham-gia") === "hien-vat" && acceptsInKind) {
      returnFocus.current = inKindChoice.current;
      setOpened({ "in-kind": true });
      setActive("in-kind");
      return;
    }
    if (params.get("tham-gia") !== "ung-ho") return;
    const resume = params.get("donation");
    if (resume && /^[a-f0-9-]{36}$/i.test(resume)) setResumeDonationId(resume);
    returnFocus.current = donationChoice.current;
    setOpened({ donation: true });
    setActive("donation");
  }, [acceptsInKind]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    if (active) {
      if (!modal.open) {
        modal.showModal();
        closeButton.current?.focus({ preventScroll: true });
      }
      scrollArea.current?.scrollTo({ top: 0 });
    } else if (modal.open) {
      modal.close();
      returnFocus.current?.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [active]);

  return (
    <LocalizedTree>
    <section className={css.participation} aria-label="Chọn cách tham gia chiến dịch">
      <div className={css.options} data-in-kind={acceptsInKind}>
        <button type="button" className={css.option} aria-haspopup="dialog" aria-expanded={active === "volunteer"}
          aria-controls="campaign-participation-dialog" ref={volunteerChoice} onClick={() => choose("volunteer")}>
          <span className={css.optionCopy}>
            <strong>Đăng ký tình nguyện</strong>
            <small>Gửi hồ sơ và theo dõi kết quả xếp ca</small>
          </span>
          <span className={css.arrow} aria-hidden="true">↗</span>
        </button>
        <button type="button" className={`${css.option} ${css.donation}`} aria-haspopup="dialog" aria-expanded={active === "donation"}
          aria-controls="campaign-participation-dialog" ref={donationChoice} onClick={() => choose("donation")}>
          <span className={css.optionCopy}>
            <strong>Ủng hộ chiến dịch</strong>
            <small>Chọn khoản đóng góp và xem tiến độ gây quỹ</small>
          </span>
          <span className={css.arrow} aria-hidden="true">↗</span>
        </button>
        {acceptsInKind && <button type="button" className={css.option} aria-haspopup="dialog"
          aria-expanded={active === "in-kind"} aria-controls="campaign-participation-dialog"
          ref={inKindChoice} onClick={() => choose("in-kind")}>
          <span className={css.optionCopy}>
            <strong>Ủng hộ hiện vật</strong>
            <small>Đặt lịch giao hoặc xem điểm tiếp nhận</small>
          </span>
          <span className={css.arrow} aria-hidden="true">↗</span>
        </button>}
      </div>

      <dialog ref={dialog} id="campaign-participation-dialog" className={css.dialog} data-mode={active ?? undefined}
        aria-labelledby={active === "volunteer" ? "volunteer-form-title" : active === "in-kind" ? "in-kind-title" : "donation-title"}
        onCancel={(event) => { event.preventDefault(); setActive(null); }}
        onPointerDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget; }}
        onClick={(event) => {
          if (pressedBackdrop.current && event.target === event.currentTarget) setActive(null);
          pressedBackdrop.current = false;
        }}>
        <div className={css.closeBar}>
          <span data-public-translation="">{campaign.title}</span>
          <button type="button" ref={closeButton} className={css.close} onClick={() => setActive(null)} aria-label="Đóng cửa sổ">
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div ref={scrollArea} className={css.scrollArea} data-participation-scroll="">
          <div id="campaign-volunteer-panel" hidden={active !== "volunteer"}>
            {opened.volunteer && <VolunteerRegistrationWizard campaign={campaign} active={active === "volunteer"}
              onDonate={() => choose("donation")} onProgressChanged={onProgressChanged} />}
          </div>
          <div id="campaign-in-kind-panel" hidden={active !== "in-kind"}>
            {opened["in-kind"] && <InKindDonationPanel campaign={campaign} />}
          </div>
          <div id="campaign-donation-panel" hidden={active !== "donation"}>
            {opened.donation && <DonationPanel campaign={campaign} resumeId={resumeDonationId}
              onVolunteer={() => choose("volunteer")} onClose={() => setActive(null)} onProgressChanged={onProgressChanged} />}
          </div>
        </div>
      </dialog>
    </section>
    </LocalizedTree>
  );
}
