"use client";

import Link from "next/link";
import { useId, useRef, type ReactNode } from "react";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "./ManagementFlow.module.css";

export function ManagementHeader({ title, description, context, back, children }: {
  title: string;
  description?: string;
  context?: ReactNode;
  back?: { href: string; label: string };
  children?: ReactNode;
}) {
  const { t } = useLocale();
  return <header className={styles.header}>
    {back && <Link className={styles.back} href={back.href}>← {t(back.label)}</Link>}
    <div className={styles.heading}>
      <div>{context && <div className={styles.context}>{context}</div>}<h1>{t(title)}</h1>{description && <p>{t(description)}</p>}</div>
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  </header>;
}

export function ManagementSections<Key extends string>({ items, value, onChange, label, disabled }: {
  items: ReadonlyArray<{ key: Key; title: string; count?: number }>;
  value: Key;
  onChange: (value: Key) => void;
  label: string;
  disabled?: boolean;
}) {
  const { t } = useLocale();
  if (items.length < 2) return null;
  return <div data-ui="tabs" className={styles.sections} role="group" aria-label={t(label)}>
    {items.map(({ key, title, count }) => <button key={key} type="button" className="quiet"
      aria-pressed={value === key} disabled={disabled} onClick={() => onChange(key)}>
      {t(title)}{count !== undefined && <small>{count}</small>}
    </button>)}
  </div>;
}

export function ManagementAction({ href, children }: { href: string; children: ReactNode }) {
  return <Link data-ui="view" className={styles.action} href={href}>{children} <span aria-hidden="true">→</span></Link>;
}

export function ConfirmManagementAction({ label, description, confirmLabel, disabled, onConfirm }: {
  label: string; description: string; confirmLabel: string; disabled: boolean; onConfirm: () => void;
}) {
  const { t } = useLocale();
  const titleId = useId();
  const helpId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return <div>
    <button type="button" className="primary" disabled={disabled} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className={styles.confirmDialog} aria-labelledby={titleId} aria-describedby={helpId}>
      <h2 id={titleId}>{label}</h2>
      <p id={helpId}>{description}</p>
      <div className={styles.actions}>
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>{t("Hủy")}</button>
        <button type="button" className="primary" disabled={disabled} onClick={() => {
          dialog.current?.close();
          onConfirm();
        }}>{confirmLabel}</button>
      </div>
    </dialog>
  </div>;
}

export function ConfirmManagementForm({ children, label, description, disabled, onConfirm, className }: {
  children: ReactNode; label: string; description: string; disabled: boolean;
  onConfirm: (form: HTMLFormElement) => void; className?: string;
}) {
  const { t } = useLocale();
  const titleId = useId();
  const helpId = useId();
  const form = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <form ref={form} className={className} onSubmit={event => {
      event.preventDefault();
      if (!disabled) dialog.current?.showModal();
    }}>
      {children}
      <button type="submit" disabled={disabled} aria-haspopup="dialog">{t(label)}</button>
    </form>
    <dialog ref={dialog} className={styles.confirmDialog} aria-labelledby={titleId} aria-describedby={helpId}>
      <h2 id={titleId}>{t(label)}</h2>
      <p id={helpId}>{t(description)}</p>
      <div className={styles.actions}>
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>{t("Hủy")}</button>
        <button type="button" className="primary" disabled={disabled} onClick={() => {
          const target = form.current;
          dialog.current?.close();
          if (target?.reportValidity()) onConfirm(target);
        }}>{t("Xác nhận")}</button>
      </div>
    </dialog>
  </>;
}
