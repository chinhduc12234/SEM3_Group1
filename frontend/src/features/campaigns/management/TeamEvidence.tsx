"use client";

import { useEffect, useState } from "react";
import { apiBlob } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "./CampaignTeamExecutionScreen.module.css";

export default function TeamEvidence({ path, image = true }: { path: string; image?: boolean }) {
  const { t } = useLocale();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function read() {
    setLoading(true);
    setError("");
    try { setUrl(URL.createObjectURL(await apiBlob(path))); }
    catch (failure) { setError((failure as Error).message); }
    finally { setLoading(false); }
  }
  return <div className={styles.evidence}>
    {url ? image
      ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={t("Ảnh minh chứng")} /></a>
      : <a href={url} download="minh-chung.pdf">{t("Tải tệp minh chứng")}</a>
      : <button className="secondary" type="button" disabled={loading} onClick={() => void read()}>
        {t(loading ? "Đang tải minh chứng…" : "Xem minh chứng")}
      </button>}
    {error && <p className="notice error" role="alert">{t(error)}</p>}
  </div>;
}
