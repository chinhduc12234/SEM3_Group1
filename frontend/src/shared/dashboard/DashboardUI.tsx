import type { ReactNode, Ref } from "react";
import Link from "next/link";
import styles from "./dashboard.module.css";

export function DashboardHeading({ title, description, context, back, actions, icon, titleRef, titleId }: {
  title: ReactNode;
  description?: ReactNode;
  context?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
  icon?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  titleId?: string;
}) {
  return <header className={styles.pageHeader}>
    {back && <Link className={styles.back} href={back.href}>← {back.label}</Link>}
    <div className={styles.heading}>
      <div className={styles.headingTitle}>
        {icon && <span className={styles.headingIcon} aria-hidden="true">{icon}</span>}
        <div>
          {context && <div className={styles.context}>{context}</div>}
          <h1 id={titleId} ref={titleRef} tabIndex={titleRef ? -1 : undefined}>{title}</h1>
          {description != null && <div className={styles.description}>{description}</div>}
        </div>
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  </header>;
}

export function DashboardAction({ href, children, primary = false }: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return <Link className={`${styles.action}${primary ? ` ${styles.primary}` : ""}`} href={href}>{children}</Link>;
}
