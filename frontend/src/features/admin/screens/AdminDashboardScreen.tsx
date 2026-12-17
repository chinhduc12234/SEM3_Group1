"use client";
import { Button } from "antd";
import { Metrics, Ring, Timeline } from "@/shared/dashboard/Insights";
import s from "@/shared/dashboard/dashboard.module.css";
import adminStyles from "@/features/admin/Admin.module.css";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import Icon from "@/features/admin/components/AdminIcon";
import AdminOrganizationOverview from "@/features/admin/organizations/AdminOrganizationOverview";
type Item = {
  id: string;
  legalName: string;
  registrationNumber: string;
  submittedAt: string | null;
};
type Result = { totalCount: number; items: Item[] };
const metrics = [
  {
    status: "",
    label: "Tổng hồ sơ",
    icon: "folder",
    note: "Tất cả tổ chức đã đăng ký",
  },
  {
    status: "PENDING_REVIEW",
    label: "Chờ xét duyệt",
    icon: "clock",
    note: "Hồ sơ cần được xem xét",
  },
  {
    status: "ACTIVE",
    label: "Đã phê duyệt",
    icon: "check",
    note: "Đã hoàn tất xét duyệt",
  },
  {
    status: "CHANGES_REQUESTED",
    label: "Cần bổ sung",
    icon: "edit",
    note: "Đang chờ tổ chức cập nhật",
  },
] as const;

export default function AdminDashboardScreen() {
  const { user } = useAuth();
  const [data, setData] = useState<Result[] | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [updated, setUpdated] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    setData(null);
    Promise.all(
      metrics.map((m) =>
        api<Result>(
          "/api/organizations?" +
            new URLSearchParams({ page: "1", status: m.status }),
        ),
      ),
    )
      .then((r) => {
        if (live) {
          setData(r);
          setUpdated(
            new Date().toLocaleTimeString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          );
        }
      })
      .catch((ex) => {
        if (live) setError(ex.message);
      });
    return () => {
      live = false;
    };
  }, [refresh]);
  const total = data?.[0].totalCount ?? 0;
  const sections = data
    ? [
        { label: "Chờ xét duyệt", value: data[1].totalCount },
        { label: "Đã phê duyệt", value: data[2].totalCount },
        { label: "Cần bổ sung", value: data[3].totalCount },
        {
          label: "Trạng thái khác",
          value: Math.max(
            0,
            total -
              data[1].totalCount -
              data[2].totalCount -
              data[3].totalCount,
          ),
        },
      ]
    : [];
  return (
    <LocalizedTree>
      <>
        <header className={s.heading}>
          <div>
            <h1>Tổng quan</h1>
            <p>
              Chào mừng trở lại, <span translate="no">{user?.fullName}</span>.
            </p>
          </div>
          <div className={s.actions}>
            <Button
              loading={!data && !error}
              onClick={() => setRefresh((x) => x + 1)}
              icon={<Icon name="refresh" size={16} />}
            >
              Làm mới
            </Button>
            <Link
              className={s.primary}
              href="/admin/organizations?status=PENDING_REVIEW"
            >
              Đến trang quản trị <Icon name="arrow" size={16} />
            </Link>
          </div>
        </header>
        {error && (
          <p className="notice error" role="alert">
            {error}{" "}
            <button className="quiet" onClick={() => setRefresh((x) => x + 1)}>
              Thử lại
            </button>
          </p>
        )}
        <Metrics
          items={metrics.map((m, i) => ({
            label: m.label,
            value: data?.[i].totalCount,
            note: m.note,
            href: "/admin/organizations?status=" + m.status,
            icon: <Icon name={m.icon} />,
          }))}
        />
        <div className={s.columns}>
          <div className={s.stack}>
            <Timeline
              dates={data?.[0].items.flatMap((item) =>
                item.submittedAt ? [item.submittedAt] : [],
              )}
              error={!!error}
            />
            <section className={s.panel}>
              <div className={s.heading}>
                <div>
                  <h2>
                    Hồ sơ chờ xét duyệt{" "}
                    <span className={adminStyles.count}>
                      {data?.[1].totalCount ?? "—"}
                    </span>
                  </h2>
                </div>
                <Link
                  className={adminStyles.inlineLink}
                  href="/admin/organizations?status=PENDING_REVIEW"
                >
                  Xem tất cả <Icon name="arrow" size={16} />
                </Link>
              </div>
              {!data ? (
                <div className={adminStyles.loading} role="status">
                  {error ? "Chưa tải được dữ liệu." : "Đang tải hồ sơ…"}
                </div>
              ) : data[1].items.length ? (
                <ul className={adminStyles.queue}>
                  {data[1].items.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <span className={adminStyles.orgAvatar}>
                        {item.legalName.charAt(0)}
                      </span>
                      <div>
                        <strong translate="no">{item.legalName}</strong>
                        <small>
                          <span translate="no">{item.registrationNumber}</span>{" "}
                          ·{" "}
                          {item.submittedAt
                            ? new Date(item.submittedAt).toLocaleDateString(
                                "vi-VN",
                              )
                            : "Chưa gửi"}
                        </small>
                      </div>
                      <Link
                        href={"/admin/organizations/" + item.id}
                        aria-label={"Xem hồ sơ " + item.legalName}
                      >
                        <Icon name="arrow" size={18} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={adminStyles.empty}>
                  <span className={adminStyles.emptyIllustration}>
                    <Icon name="check" size={36} />
                  </span>
                  <h3>Mọi việc đã gọn gàng!</h3>
                  <p>
                    Hiện chưa có hồ sơ chờ xét duyệt. Khi tổ chức gửi hồ sơ mới,
                    bạn sẽ tìm thấy tại đây.
                  </p>
                  <Link
                    href="/admin/organizations?status="
                    className={adminStyles.inlineLink}
                  >
                    Xem tất cả hồ sơ <Icon name="arrow" size={16} />
                  </Link>
                </div>
              )}
            </section>
          </div>
          <div className={s.stack}>
            <Ring title="Phân bố trạng thái" rows={sections} />
            <AdminOrganizationOverview key={refresh} />
            {updated && <small>Cập nhật lúc {updated}</small>}
          </div>
        </div>
        <section className={s.guide}>
          <div>
            <span className={adminStyles.eyebrow}>NGUYÊN TẮC ĐỒNG HÀNH</span>
            <h2>Xét duyệt bằng sự cẩn trọng.</h2>
          </div>
          <div>
            <Icon name="search" />
            <h3>Đối chiếu thông tin</h3>
            <p>Kiểm tra tổ chức và người đại diện.</p>
          </div>
          <div>
            <Icon name="folder" />
            <h3>Đọc hồ sơ pháp lý</h3>
            <p>Xem đầy đủ các giấy tờ đính kèm.</p>
          </div>
          <div>
            <Icon name="edit" />
            <h3>Phản hồi rõ ràng</h3>
            <p>Ghi nhận lý do cho mỗi quyết định.</p>
          </div>
        </section>
      </>
    </LocalizedTree>
  );
}
