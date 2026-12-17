"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ConfigProvider,
  Drawer,
  AutoComplete,
  Input,
  Button,
  Avatar,
} from "antd";
import {
  SearchOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  LogoutOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { LanguageSwitch } from "@/shared/i18n/LanguageSwitch";
import NotificationBell from "@/features/notifications/components/NotificationBell";
import SiteLogo from "@/shared/site/SiteLogo";
import pages from "./pages.module.css";
import s from "./dashboard.module.css";

export default function Frame({
  activeHref,
  root,
  links,
  children,
  organization,
  role,
}: {
  activeHref?: string;
  root: string;
  links: { href: string; label: string; icon: ReactNode }[];
  children: ReactNode;
  organization?: string;
  role: string;
}) {
  const { user, logout } = useAuth();
  const { t, locale } = useLocale();
  const router = useRouter();
  const [fold, setFold] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.querySelector("input")?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  const path = usePathname();
  const overview = path === root;
  const section = path.slice(root.length + 1).split("/")[0];
  const active = activeHref ?? (overview ? root : root + "/" + section);
  const admin = root === "/admin";
  const name = user?.fullName || t(role);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
  const account = admin ? "/admin/owner-profiles" : root + "/account";
  const title = t(admin ? "Không gian quản trị" : "Quản lý tổ chức");
  const sidebar = (
    <div className={s.rail}>
      <SiteLogo href={root} label={title} />
      <div className={s.caption}>{title}</div>
      {organization && (
        <strong className={s.org} translate="no">
          {organization}
        </strong>
      )}
      <nav aria-label={title}>
        {links.map(({ href, label, icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === active ? "page" : undefined}
            title={t(label)}
            onClick={() => setOpen(false)}
          >
            {icon}
            <span>{t(label)}</span>
          </Link>
        ))}
      </nav>
      <footer>
        <Link href={account} title={name}>
          <Avatar style={{ background: "#202124" }}>{initials}</Avatar>
          <div>
            <strong translate="no">{name}</strong>
            <small>{t(role)}</small>
          </div>
        </Link>
        <Button
          type="text"
          loading={busy}
          aria-label={t("Đăng xuất")}
          title={t("Đăng xuất")}
          icon={<LogoutOutlined />}
          onClick={async () => {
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
          }}
        />
      </footer>
    </div>
  );
  const placeholder = locale === "en" ? "Find a page" : "Tìm trang";
  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: "#18191b",
          borderRadius: 9,
          fontFamily: "Arial, sans-serif",
          controlHeight: 36,
        },
      }}
    >
      <div className={s.frame} data-fold={fold}>
        <aside>{sidebar}</aside>
        <Drawer
          placement="left"
          open={open}
          onClose={() => setOpen(false)}
          title={title}
          styles={{ body: { padding: 0 } }}
          size={290}
        >
          {sidebar}
        </Drawer>
        <div className={s.body}>
          <header className={s.bar}>
            <Button
              type="text"
              className={s.desktop}
              aria-expanded={!fold}
              aria-label={t(fold ? "Mở điều hướng" : "Đóng điều hướng")}
              onClick={() => setFold(!fold)}
              icon={fold ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            />
            <Button
              type="text"
              className={s.mobile}
              aria-label={t("Mở điều hướng")}
              onClick={() => setOpen(true)}
              icon={<MenuUnfoldOutlined />}
            />
            <div ref={search} className={s.search}>
              <AutoComplete
                key={path}
                style={{ width: "100%" }}
                popupMatchSelectWidth={260}
                options={links.map((l) => ({
                  value: l.href,
                  label: t(l.label),
                }))}
                filterOption={(v, o) =>
                  String(o?.label).toLowerCase().includes(v.toLowerCase())
                }
                onSelect={(href) => router.push(href)}
                allowClear
              >
                <Input
                  aria-label={placeholder}
                  placeholder={placeholder}
                  prefix={<SearchOutlined />}
                  suffix={<kbd>Ctrl K</kbd>}
                />
              </AutoComplete>
            </div>
            <LanguageSwitch />
            <NotificationBell href={root + "/notifications"} />
            <Link
              aria-label={admin ? t("Quản lý hồ sơ Owner") : name}
              href={account}
            >
              <Avatar style={{ background: "#eee", color: "#222" }}>
                {initials}
              </Avatar>
            </Link>
          </header>
          <div
            className={overview ? undefined : "ga-dashboard"}
            data-ow-shell={admin || overview ? undefined : ""}
          >
            <main
              className={overview ? undefined : pages.page}
              data-section={section}
              data-ow-content={admin || overview ? undefined : ""}
            >
              {error && <p role="alert">{error}</p>}
              {children}
            </main>
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
}
