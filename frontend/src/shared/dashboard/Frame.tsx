"use client";

import { useId, useState, useEffect, useRef, type ReactNode } from "react";
import { ConfigProvider, Drawer, AutoComplete, Input, Button, Avatar } from "antd";
import { SearchOutlined, MenuFoldOutlined, MenuUnfoldOutlined, LogoutOutlined } from "@ant-design/icons";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { LanguageSwitch } from "@/shared/i18n/LanguageSwitch";
import NotificationBell from "@/features/notifications/components/NotificationBell";
import SiteLogo from "@/shared/site/SiteLogo";
import pages from "./pages.module.css";
import styles from "./Frame.module.css";

export type DashboardNavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  group: string;
};

const theme = {
  token: {
    colorPrimary: "#11645a",
    colorText: "#182521",
    borderRadius: 9,
    fontFamily: "Segoe UI, system-ui, sans-serif",
    controlHeight: 38,
  },
};

export default function Frame({
  activeHref, accountHref, root, links, children, organization, role,
}: {
  activeHref?: string;
  accountHref?: string | false;
  root: string;
  links: DashboardNavItem[];
  children: ReactNode;
  organization?: string;
  role: string;
}) {
  const { user, logout } = useAuth();
  const { t, locale } = useLocale();
  const router = useRouter();
  const path = usePathname();
  const railId = useId();
  const [fold, setFold] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function focus(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.querySelector("input")?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);

  const overview = path === root;
  const section = path.slice(root.length + 1).split("/")[0];
  const active = activeHref ?? (overview ? root : root + "/" + section);
  const admin = root === "/admin";
  const title = t(admin ? "Không gian quản trị" : "Quản lý tổ chức");
  const name = user?.fullName || t(role);
  const initials = name.trim().split(/\s+/).slice(-2).map(part => part[0]).join("").toUpperCase();
  const account = accountHref ?? (admin ? "/admin/owner-profiles" : root + "/account");
  const notificationHref = root + "/notifications";
  const sectionLabel = links.find(link => link.href === active)?.label
    ?? (section === "notifications" ? "Thông báo" : undefined);
  const groups = new Map<string, DashboardNavItem[]>();
  for (const link of links) {
    const group = groups.get(link.group);
    if (group) group.push(link);
    else groups.set(link.group, [link]);
  }
  const options = links.map(link => ({ value: link.href, label: t(link.label) }));
  if (!options.some(option => option.value === notificationHref)) {
    options.push({ value: notificationHref, label: t("Thông báo") });
  }

  async function signOut() {
    setBusy(true);
    setOpen(false);
    setError("");
    try {
      await logout();
      router.replace("/login");
    } catch {
      setError(t("Chưa đăng xuất được. Vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  }

  const identity = <>
    <Avatar className={styles.avatar} aria-hidden="true">{initials}</Avatar>
    <div className={styles.identity}>
      <strong translate="no">{name}</strong>
      <small>{t(role)}</small>
    </div>
  </>;
  const rail = <div className={styles.rail}>
    <div className={styles.brand}>
      <SiteLogo href={root} label={title} onClick={() => setOpen(false)} />
    </div>
    <div className={styles.space}>
      <span>{title}</span>
      {organization && <strong translate="no" title={organization}>{organization}</strong>}
    </div>
    <nav aria-label={title} className={styles.navigation}>
      {Array.from(groups, ([group, items]) => <div className={styles.group} key={group}>
        <div className={styles.groupTitle}>{t(group)}</div>
        {items.map(({ href, label, icon }) => <Link
          key={href} href={href}
          aria-current={href === active ? "page" : undefined}
          aria-label={t(label)}
          title={t(label)}
          onClick={() => setOpen(false)}
        >
          {icon}<span>{t(label)}</span>
        </Link>)}
      </div>)}
    </nav>
    <footer className={styles.footer}>
      {account
        ? <Link href={account} className={styles.person} title={name} onClick={() => setOpen(false)}>{identity}</Link>
        : <div className={styles.person} title={name}>{identity}</div>}
      <Button type="text" loading={busy} aria-label={t("Đăng xuất")} title={t("Đăng xuất")}
        icon={<LogoutOutlined />} onClick={signOut} />
    </footer>
  </div>;
  const placeholder = locale === "en" ? "Find a page" : "Tìm trang";

  return <ConfigProvider theme={theme}>
    <div className={styles.frame} data-dashboard={admin ? "admin" : "organization"} data-fold={fold}>
      <aside id={railId} className={styles.sidebar}>{rail}</aside>
      <Drawer placement="left" open={open} onClose={() => setOpen(false)} title={title}
        styles={{ body: { padding: 0 } }} size={290}>
        {rail}
      </Drawer>
      <div className={styles.body}>
        <header className={styles.bar}>
          <Button type="text" className={styles.desktop}
            aria-expanded={!fold} aria-controls={railId}
            aria-label={t(fold ? "Mở điều hướng" : "Đóng điều hướng")}
            onClick={() => setFold(value => !value)} icon={fold ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} />
          <Button type="text" className={styles.mobile} aria-expanded={open}
            aria-label={t("Mở điều hướng")} onClick={() => setOpen(true)} icon={<MenuUnfoldOutlined />} />
          {sectionLabel && <span className={styles.location}>{t(sectionLabel)}</span>}
          <div ref={search} className={styles.search}>
            <AutoComplete key={path} className={styles.searchInput}
              popupMatchSelectWidth={260} options={options} virtual={false}
              filterOption={(value, option) => String(option?.label).toLocaleLowerCase(locale).includes(value.toLocaleLowerCase(locale))}
              onSelect={href => router.push(href)} allowClear>
              <Input aria-label={placeholder} placeholder={placeholder}
                prefix={<SearchOutlined />} suffix={<kbd>Ctrl K</kbd>} />
            </AutoComplete>
          </div>
          <div className={styles.tools}>
            <LanguageSwitch />
            <NotificationBell href={notificationHref} />
            {account
              ? <Link href={account} aria-label={admin ? t("Quản lý hồ sơ Owner") : name}>
                <Avatar className={styles.avatar}>{initials}</Avatar>
              </Link>
              : <span title={name}><Avatar className={styles.avatar} aria-label={name}>{initials}</Avatar></span>}
          </div>
        </header>
        <div className={`${styles.canvas}${overview ? "" : " ga-dashboard"}`}
          data-ow-shell={admin || overview ? undefined : ""}>
          <main className={`${styles.content} ${overview ? pages.overview : pages.page}`}
            data-section={section} data-ow-content={admin || overview ? undefined : ""}>
            {error && <p className="notice error" role="alert">{error}</p>}
            {children}
          </main>
        </div>
      </div>
    </div>
  </ConfigProvider>;
}
