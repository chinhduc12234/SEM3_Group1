"use client";

import { Toaster } from "sonner";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "./AppToaster.module.css";

export default function AppToaster() {
  const { t } = useLocale();
  return <Toaster position="bottom-right" visibleToasts={3} duration={5000} richColors closeButton
    containerAriaLabel={t("Phản hồi thao tác")}
    toastOptions={{
      closeButtonAriaLabel: t("Đóng thông báo"),
      classNames: { toast: styles.toast, title: styles.title, closeButton: styles.close },
    }} />;
}
