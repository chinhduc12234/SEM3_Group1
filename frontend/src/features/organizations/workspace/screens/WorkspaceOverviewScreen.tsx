"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useWorkspace } from "@/features/organizations/workspace/WorkspaceContext";
import { focusAreas } from "@/features/organizations/types/workspace";
import WorkspaceImage from "@/features/organizations/workspace/components/WorkspaceImage";
import styles from "@/features/organizations/workspace/Workspace.module.css";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Progress } from "antd";
import {
  TeamOutlined,
  MailOutlined,
  FlagOutlined,
  WalletOutlined,
  EditOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import { Metrics, Ring, Timeline } from "@/shared/dashboard/Insights";
import s from "@/shared/dashboard/dashboard.module.css";
import { api } from "@/shared/api/api";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useState } from "react";

function ActivityChart({ id }: { id: string }) {
  const [dates, setDates] = useState<string[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<{ items: { at: string }[] }>(
      `/api/organizations/${id}/workspace/activity?page=1`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted) setDates(result.items.map((x) => x.at));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id]);
  return <Timeline owner dates={dates} error={error} />;
}

export default function WorkspaceOverviewScreen() {
  const { data } = useWorkspace();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { locale } = useLocale();
  const root = `/organizations/${id}/manage`;
  const isOwner = data.roles.includes("OWNER");
  useEffect(() => {
    if (!isOwner)
      router.replace(
        `${root}/${
          data.roles.some((role) =>
            [
              "CAMPAIGN_MANAGER",
              "VOLUNTEER_COORDINATOR",
              "FINANCE_MANAGER",
            ].includes(role),
          )
            ? "work"
            : "field-work"
        }`,
      );
  }, [data.roles, isOwner, root, router]);
  if (!isOwner) return null;
  const stats = data.statistics;
  const money =
    stats.donatedAmount == null
      ? "—"
      : new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", {
          style: "currency",
          currency: "VND",
          maximumFractionDigits: 0,
        }).format(stats.donatedAmount);
  const missingDetails = [
    !data.profile.hasLogo && "Thêm logo tổ chức",
    !data.profile.hasCover && "Thêm ảnh bìa",
    !data.profile.website && "Bổ sung website",
  ].filter(Boolean) as string[];

  return (
    <LocalizedTree>
      <>
        <header className={s.heading}>
          <div>
            <h1>Tổng quan tổ chức</h1>
            <div className={s.identity}>
              {data.profile.hasLogo && (
                <WorkspaceImage
                  id={data.id}
                  kind="logo"
                  version={data.profile.version}
                />
              )}
              <span translate="no">{data.profile.displayName}</span>
              <span className={s.live}>Đang hoạt động</span>
            </div>
          </div>
          <div className={s.actions}>
            <Link href={`${root}/campaigns`}>Xem tất cả chương trình</Link>
            <Link className={s.primary} href={`${root}/work`}>
              Mở việc cần xử lý →
            </Link>
          </div>
        </header>
        <Metrics
          items={[
            {
              label: "Thành viên hoạt động",
              value: stats.activeMembers,
              note:
                stats.staffCount + (locale === "en" ? " staff" : " nhân sự"),
              icon: <TeamOutlined />,
            },
            {
              label: "Lời mời đang chờ",
              value: stats.pendingInvitations,
              icon: <MailOutlined />,
            },
            {
              label: "Chiến dịch",
              value: stats.campaigns,
              note: stats.campaigns == null ? "Chưa có dữ liệu" : undefined,
              icon: <FlagOutlined />,
            },
            {
              label: "Tổng quyên góp",
              value: money,
              note:
                stats.donatedAmount == null
                  ? "Chưa có dữ liệu"
                  : "Tổng đã ghi nhận",
              icon: <WalletOutlined />,
            },
          ]}
        />
        <div className={s.columns}>
          <div className={s.stack}>
            {data.canManageMembers && (
              <ActivityChart key={data.id} id={data.id} />
            )}
            <section className={s.panel}>
              <div className={styles.ownerPanelHeading}>
                <h2>Việc cần theo dõi</h2>
              </div>
              <div className={styles.ownerQuickLinks}>
                <Link href={`${root}/members`}>
                  <span className={styles.ownerQuickIcon} aria-hidden="true">
                    <TeamOutlined />
                  </span>
                  <span>
                    <strong>Quản lý nhân sự</strong>
                    <small>Mời thành viên và cập nhật vai trò</small>
                  </span>
                  <span className={styles.ownerArrow} aria-hidden="true">
                    →
                  </span>
                </Link>
                <Link href={`${root}/profile`}>
                  <span className={styles.ownerQuickIcon} aria-hidden="true">
                    <EditOutlined />
                  </span>
                  <span>
                    <strong>Cập nhật thông tin</strong>
                    <small>Chỉnh sửa hồ sơ và nhận diện tổ chức</small>
                  </span>
                  <span className={styles.ownerArrow} aria-hidden="true">
                    →
                  </span>
                </Link>
                <Link href={`${root}/work`}>
                  <span className={styles.ownerQuickIcon} aria-hidden="true">
                    <FlagOutlined />
                  </span>
                  <span>
                    <strong>Duyệt chiến dịch</strong>
                    <small>Xem xét nội dung và phân công phụ trách</small>
                  </span>
                  <span className={styles.ownerArrow} aria-hidden="true">
                    →
                  </span>
                </Link>
                {data.pendingLegalChange && (
                  <Link href={`${root}/legal`}>
                    <span className={styles.ownerQuickIcon} aria-hidden="true">
                      <FileTextOutlined />
                    </span>
                    <span>
                      <strong>Yêu cầu pháp lý đang chờ</strong>
                      <small>Mở hồ sơ để xem và xử lý thay đổi</small>
                    </span>
                    <span className={styles.ownerArrow} aria-hidden="true">
                      →
                    </span>
                  </Link>
                )}
              </div>
            </section>
          </div>
          <div className={s.stack}>
            <Ring
              title="Thành viên hoạt động"
              rows={[
                { label: "Nhân sự", value: stats.staffCount },
                {
                  label: "Chủ tổ chức",
                  value: Math.max(0, stats.activeMembers - stats.staffCount),
                },
              ]}
            />
            <aside className={s.panel}>
              <div className={styles.ownerPanelHeading}>
                <h2>Hoàn thiện hồ sơ</h2>
                <Link className={styles.ownerTextLink} href={`${root}/profile`}>
                  Chỉnh sửa
                </Link>
              </div>
              <div className={styles.ownerProfileCard}>
                <div className={styles.ownerProfileProgress}>
                  <span>
                    {missingDetails.length
                      ? "Đang hoàn thiện"
                      : "Hồ sơ cơ bản đã đủ"}
                  </span>
                  <strong>
                    {missingDetails.length
                      ? `${3 - missingDetails.length}/3`
                      : "3/3"}
                  </strong>
                </div>
                <Progress
                  percent={Math.round(((3 - missingDetails.length) * 100) / 3)}
                  showInfo={false}
                  strokeColor="#009e93"
                />
                {missingDetails.length ? (
                  <ul>
                    {missingDetails.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.ownerProfileComplete}>
                    Tên hiển thị, logo và ảnh bìa đã sẵn sàng để giới thiệu tổ
                    chức.
                  </p>
                )}
              </div>
              <div className={styles.ownerFocusAreas}>
                <span>Lĩnh vực hoạt động</span>
                <div>
                  {data.profile.focusAreas.length ? (
                    data.profile.focusAreas.map((area) => (
                      <span key={area}>{focusAreas[area] || area}</span>
                    ))
                  ) : (
                    <small>Chưa cập nhật</small>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </>
    </LocalizedTree>
  );
}
