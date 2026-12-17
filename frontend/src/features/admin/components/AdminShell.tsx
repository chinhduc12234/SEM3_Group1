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
          { href: "/admin", label: "Tổng quan", icon: <Icon name="grid" /> },
          {
            href: "/admin/organizations",
            label: "Quản trị tổ chức",
            icon: <Icon name="folder" />,
          },
          {
            href: "/admin/organization-directory",
            label: "Danh bạ tổ chức",
            icon: <Icon name="globe" />,
          },
          {
            href: "/admin/catalogs",
            label: "Danh mục dùng chung",
            icon: <Icon name="folder" />,
          },
          {
            href: "/admin/file-incidents",
            label: "Tệp bị chặn",
            icon: <Icon name="shield" />,
          },
          {
            href: "/admin/owner-profiles",
            label: "Hồ sơ Owner",
            icon: <Icon name="user" />,
          },
          {
            href: "/",
            label: "Xem trang cộng đồng",
            icon: <Icon name="globe" />,
          },
        ]}
      >
        {children}
      </Frame>
    </Protected>
  );
}
