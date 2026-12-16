"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";

type Preferences = { activityReminders: boolean; savedRecruitment: boolean };
const path = "/api/notifications/preferences";

export default function NotificationPreferencesPanel() {
  const { t } = useLocale();
  const [value, setValue] = useState<Preferences>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<Preferences>(path, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setValue(result);
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  async function change(name: keyof Preferences, checked: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setValue(await api<Preferences>(path, { method: "PUT", body: JSON.stringify({ [name]: checked }) }));
      setMessage("Đã lưu tùy chọn thông báo.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <h2>{t("Tùy chọn thông báo")}</h2>
    {error && <p role="alert" className="notice error">{t(error)} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {message && <p role="status" className="notice success">{t(message)}</p>}
    {value ? <fieldset disabled={busy}>
      <legend>{t("Áp dụng cho thông báo mới của tài khoản")}</legend>
      <label><input type="checkbox" checked={value.activityReminders}
        onChange={event => void change("activityReminders", event.target.checked)} /> {t("Nhắc lịch hoạt động")}</label>
      <label><input type="checkbox" checked={value.savedRecruitment}
        onChange={event => void change("savedRecruitment", event.target.checked)} /> {t("Chiến dịch đã lưu có suất tình nguyện")}</label>
    </fieldset> : !error && <p role="status">{t("Đang tải tùy chọn thông báo…")}</p>}
  </section>;
}
