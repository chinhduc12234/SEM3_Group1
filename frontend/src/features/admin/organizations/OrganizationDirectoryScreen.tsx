"use client";
import workspaceStyles from "@/features/organizations/workspace/Workspace.module.css";
import adminStyles from "@/features/admin/Admin.module.css";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/shared/api/api";
import { focusAreas } from "@/features/organizations/types/workspace";
import type { PageResult } from "@/shared/api/pagination";
type Organization = {
  id: string;
  legalName: string;
  representativeName: string;
  representativeTitle: string;
  memberCount: number;
  staffCount: number;
  mission: string;
  focusAreas: string[];
};
type LegalRequest = {
  id: string;
  organizationId: string;
  organizationName: string;
  reason: string;
  createdAt: string;
};
export default function OrganizationDirectoryScreen() {
  const [result, setResult] = useState<PageResult<Organization> | null>(null);
  const [changes, setChanges] = useState<PageResult<LegalRequest> | null>(null);
  const [page, setPage] = useState(1);
  const [legalPage, setLegalPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    setResult(null);
    api<PageResult<Organization>>(
      "/api/organizations/admin/directory?" +
        new URLSearchParams({ page: String(page), search: query, focus }),
    )
      .then((data) => {
        if (live) setResult(data);
      })
      .catch((ex) => {
        if (live) setError(ex.message);
      });
    return () => {
      live = false;
    };
  }, [page, query, focus, refresh]);
  useEffect(() => {
    api<PageResult<LegalRequest>>(`/api/organizations/admin/legal-changes?page=${legalPage}`)
      .then(setChanges)
      .catch((ex) => setError(ex.message));
  }, [legalPage, refresh]);
  return (
    <LocalizedTree>
      <>
        <div className={workspaceStyles.adminHeading}>
          <div>
            <p className={adminStyles.eyebrow}>GIÁM SÁT & MINH BẠCH</p>
            <h1>Danh bạ tổ chức</h1>
            <p>Thông tin vận hành và người phụ trách của các tổ chức đã được phê duyệt.</p>
          </div>
          <button className="secondary" onClick={() => setRefresh(refresh + 1)}>
            Làm mới
          </button>
        </div>
        <section className={adminStyles.panel}>
          <form
            data-ui="filters" className="form-grid"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setPage(1);
              setQuery(search.trim());
            }}
          >
            <label>
              Tên tổ chức / người đại diện
              <input
                maxLength={100}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tổ chức…"
              />
            </label>
            <label>
              Lĩnh vực hoạt động
              <select
                value={focus}
                onChange={(e) => {
                  setFocus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả lĩnh vực</option>
                {Object.entries(focusAreas).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <button>Tìm kiếm</button>
            </div>
          </form>
          <h2 style={{ marginTop: 24 }}>
            {result ? `${result.totalCount} tổ chức đang hoạt động` : "Đang tải tổ chức…"}
          </h2>
          <div data-directory-grid="">
          {result?.items.map((item) => (
            <article className={`panel ${workspaceStyles.directoryCard}`} key={item.id}>
              <h3 translate="no">{item.legalName}</h3>
              <div className={workspaceStyles.tags}>
                {item.focusAreas.map((x) => (
                  <span className="badge" key={x}>
                    {focusAreas[x]}
                  </span>
                ))}
              </div>
              <p>{item.mission}</p>
              <p className="muted">
                Đại diện: <span translate="no">{item.representativeName}</span> · {item.representativeTitle}
              </p>
              <p>
                <strong>{item.memberCount}</strong> thành viên hoạt động ·{" "}
                <strong>{item.staffCount}</strong> nhân sự ngoài OWNER
              </p>
              <div className="actions">
                <Link
                  className="button secondary"
                  href={`/admin/organization-directory/${item.id}`}
                >
                  Xem tổ chức & người phụ trách →
                </Link>
              </div>
            </article>
          ))}
          </div>
          {result?.totalCount === 0 && (
            <p>Chưa có tổ chức phù hợp. Hồ sơ chờ duyệt nằm ở mục Quản trị tổ chức.</p>
          )}
          {result && result.totalCount > 20 && (
            <div className={workspaceStyles.pagination}>
              <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Trang trước
              </button>
              <span>Trang {page}</span>
              <button
                className="secondary"
                disabled={page * 20 >= result.totalCount}
                onClick={() => setPage(page + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
        <section className={adminStyles.panel} style={{ marginTop: 24 }}>
          <h2>Thay đổi pháp lý chờ xét duyệt {changes && `(${changes.totalCount})`}</h2>
          {changes?.items.map((item) => (
            <div className="upload-row" key={item.id}>
              <div>
                <strong translate="no">{item.organizationName}</strong>
                <p>{item.reason}</p>
                <small>{new Date(item.createdAt).toLocaleString("vi-VN")}</small>
              </div>
              <Link href={`/admin/organization-directory/${item.organizationId}/legal/${item.id}`}>
                Đối chiếu và xét duyệt →
              </Link>
            </div>
          ))}
          {changes?.totalCount === 0 && <p>Không có yêu cầu pháp lý đang chờ.</p>}
          {changes && changes.totalCount > 20 && (
            <div className={workspaceStyles.pagination}>
              <button
                className="secondary"
                disabled={legalPage === 1}
                onClick={() => setLegalPage(legalPage - 1)}
              >
                Trang trước
              </button>
              <span>Trang {legalPage}</span>
              <button
                className="secondary"
                disabled={legalPage * 20 >= changes.totalCount}
                onClick={() => setLegalPage(legalPage + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </>
    </LocalizedTree>
  );
}
