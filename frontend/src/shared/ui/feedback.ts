"use client";

import Swal from "sweetalert2";
import { translateText } from "@/shared/i18n/translate";
import styles from "./feedback.module.css";

function t(text: string) {
  return translateText(text, document.documentElement.lang === "en" ? "en" : "vi");
}

// A native modal makes everything outside it inert, including body portals.
function target() {
  return document.activeElement?.closest<HTMLElement>("dialog[open]")
    ?? document.querySelector<HTMLElement>("dialog:modal")
    ?? document.body;
}

const pending: { text: string; icon: "success" | "error" }[] = [];
let confirming = false;
let showingToast = false;

async function flush() {
  if (confirming || showingToast) return;
  const next = pending.shift();
  if (!next) return;
  showingToast = true;
  try {
    await Swal.fire({
      target: target(), toast: true, position: "bottom-end",
      icon: next.icon, titleText: t(next.text),
      iconColor: next.icon === "success" ? "#11845d" : "#c53440",
      showConfirmButton: false, showCloseButton: true,
      closeButtonAriaLabel: t("Đóng thông báo"),
      timer: next.icon === "success" ? 3600 : 5500, timerProgressBar: true,
      returnFocus: false,
      customClass: { container: styles.layer, popup: styles.toast },
      didOpen(popup) {
        popup.addEventListener("mouseenter", () => Swal.stopTimer());
        popup.addEventListener("mouseleave", () => Swal.resumeTimer());
      },
    });
  } finally {
    showingToast = false;
    setTimeout(flush, 300);
  }
}

function enqueue(text: string, icon: "success" | "error") {
  if (!text || pending.some(item => item.text === text && item.icon === icon)) return;
  pending.push({ text, icon });
  // Let React close any completed editor before choosing the portal target.
  requestAnimationFrame(() => requestAnimationFrame(flush));
}

export const toast = {
  success: (text: string) => enqueue(text, "success"),
  error: (text: string) => enqueue(text, "error"),
};

export async function confirmAction(text: string, danger = false) {
  if (confirming) return false;
  confirming = true;
  try {
    // A fast response can unmount the enclosing dialog. Finish focus and
    // backdrop cleanup before allowing the mutation to start.
    let finish!: () => void;
    const closed = new Promise<void>(resolve => { finish = resolve; });
    const result = await Swal.fire({
      didDestroy: finish,
      target: target(), titleText: t("Xác nhận"), text,
      icon: danger ? "warning" : "question", iconColor: danger ? "#c53440" : "#127453",
      showCancelButton: true, reverseButtons: true, focusCancel: true,
      confirmButtonText: t("Xác nhận"), cancelButtonText: t("Hủy"),
      buttonsStyling: false, heightAuto: false, keydownListenerCapture: true,
      customClass: {
        container: styles.layer, popup: styles.modal, actions: styles.actions,
        confirmButton: danger ? styles.danger : styles.confirm, cancelButton: styles.cancel,
      },
    });
    await closed;
    return result.isConfirmed;
  } finally {
    confirming = false;
    setTimeout(flush, 300);
  }
}
