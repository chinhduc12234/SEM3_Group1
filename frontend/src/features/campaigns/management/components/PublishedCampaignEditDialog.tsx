import { useEffect, useId, useRef } from "react";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import type { Campaign } from "../../types/campaigns";
import styles from "../CampaignManagement.module.css";
import type { CampaignManagementModel } from "../hooks/useCampaignManagement";
import CampaignAttachments from "./CampaignAttachments";
import CampaignEditFields from "./CampaignEditFields";

export default function PublishedCampaignEditDialog({ model, selected }: {
  model: CampaignManagementModel;
  selected: Campaign;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { busy, error, message, publishedEditable, closePublishedEditor, save } = model;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <LocalizedTree>
      <dialog
        ref={dialog}
        className={styles.publishedEditDialog}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          closePublishedEditor();
        }}
      >
        <header className={styles.publishedEditHeader}>
          <div>
            <h2 id={titleId}>Chỉnh sửa chiến dịch</h2>
            <p translate="no">{selected.title}</p>
          </div>
          <button type="button" className="secondary" disabled={busy} autoFocus
            onClick={closePublishedEditor} aria-label="Đóng biểu mẫu chiến dịch">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        {error && <p className={`notice error ${styles.publishedEditFeedback}`} role="alert">{error}</p>}
        {message && <p className={`notice success ${styles.publishedEditFeedback}`} role="status">{message}</p>}
        <div className={styles.publishedEditContent}>
          {publishedEditable && <p className="notice">
            Chiến dịch đã được duyệt: được sửa tên và mô tả; các thông tin quan trọng đã khóa.
          </p>}
          <form onSubmit={(event) => void save(event)}>
            <fieldset className={styles.conceptForm} disabled={busy || !publishedEditable}>
              <CampaignEditFields busy={busy} publishedEditable={publishedEditable} selected={selected} onCancel={closePublishedEditor} />
            </fieldset>
          </form>
          <CampaignAttachments
            action={model.action}
            busy={busy}
            mediaPreviews={model.mediaPreviews}
            publishedEditable={publishedEditable}
            selected={selected}
            setMessage={model.setMessage}
            setSelected={model.setSelected}
          />
        </div>
      </dialog>
    </LocalizedTree>
  );
}
