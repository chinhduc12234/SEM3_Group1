"use client";
import Frame from "@/shared/dashboard/Frame";
import type { ReactNode } from "react";
import Protected from "@/features/auth/components/Protected";
import Icon from "@/features/admin/components/AdminIcon";

export default function AdminShell({ children }: { children: ReactNode }) {
  return (
    <Protected admin>
      <Frame
        root="/admin"
        role="Quản trị viên hệ thống"
        links={[
          { href: "/admin", label: "Tổng quan", icon: <Icon name="grid" />, group: "Tổng quan" },
          {
            href: "/admin/organizations",
            label: "Quản trị tổ chức",
            icon: <Icon name="folder" />,
            group: "Quản lý tổ chức",
          },
          {
            href: "/admin/organization-directory",
            label: "Danh bạ tổ chức",
            icon: <Icon name="globe" />,
            group: "Quản lý tổ chức",
          },
          {
            href: "/admin/catalogs",
            label: "Danh mục dùng chung",
            icon: <Icon name="folder" />,
            group: "Công cụ hệ thống",
          },
          {
            href: "/admin/file-incidents",
            label: "Tệp bị chặn",
            icon: <Icon name="shield" />,
            group: "Công cụ hệ thống",
          },
          {
            href: "/admin/owner-profiles",
            label: "Hồ sơ Owner",
            icon: <Icon name="user" />,
            group: "Công cụ hệ thống",
          },
          {
            href: "/admin/notifications",
            label: "Thông báo",
            icon: <Icon name="clock" />,
            group: "Khác",
          },
          {
            href: "/",
            label: "Xem trang cộng đồng",
            icon: <Icon name="globe" />,
            group: "Khác",
          },
        ]}
      >
        {children}
      </Frame>
    </Protected>
  );
}
