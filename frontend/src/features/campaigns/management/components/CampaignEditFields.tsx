import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { campaignFields } from "@/features/campaigns/management/campaignManagement";
import type { Campaign } from "@/features/campaigns/types/campaigns";
import { useCampaignCauses } from "@/features/campaigns/hooks/useCampaignCauses";
import styles from "../CampaignManagement.module.css";

type Props = {
  busy: boolean;
  publishedEditable: boolean;
  selected: Campaign;
  onCancel: () => void;
};

export default function CampaignEditFields({
  busy,
  publishedEditable,
  selected,
  onCancel,
}: Props) {
  const catalog = useCampaignCauses();
  return (
    <LocalizedTree>
      <>
        <div className={styles.conceptFields}>
          {campaignFields.map(([key, label, type]) => {
            const locked = publishedEditable && key !== "title" && key !== "description";
            const fullWidth = type === "textarea" || key === "title";
            return (
              <label key={key} className={fullWidth ? styles.conceptWide : undefined}>
                {label}
                {type === "select" ? (
                  <select disabled={locked || catalog.loading || catalog.failed} name={key} defaultValue={selected.cause}>
                    <option value="">{catalog.loading ? "Đang tải danh mục…" : "Chọn danh mục"}</option>
                    {catalog.choices(selected.cause).map(({ code, name }) => (
                      <option key={code} value={code}>{name}</option>
                    ))}
                  </select>
                ) : type === "textarea" ? (
                  <textarea
                    name={key}
                    readOnly={locked}
                    required
                    minLength={1}
                    maxLength={key === "description" ? 10000 : 4000}
                    defaultValue={selected[key]}
                  />
                ) : (
                  <input
                    name={key}
                    readOnly={locked}
                    type={type}
                    required={key !== "contactEmail"}
                    min={type === "number" ? 1 : undefined}
                    step={key === "goalAmount" ? "0.01" : undefined}
                    maxLength={key === "title" ? 200 : 400}
                    defaultValue={selected[key] ?? ""}
                  />
                )}
              </label>
            );
          })}
        </div>
        <div className={`actions ${styles.conceptActions}`}>
          <button type="submit">{publishedEditable ? "Lưu thay đổi" : "Lưu bản nháp"}</button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onCancel}
          >
            Hủy
          </button>
        </div>
      </>
    </LocalizedTree>
  );
}
