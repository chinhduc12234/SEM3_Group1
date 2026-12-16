"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { formatCampaignDate } from "@/features/campaigns/formatCampaignDate";
import { campaignTypes } from "@/features/campaigns/types/campaigns";
import { organizationTypes, type PublicOrganization } from "../publicOrganization";
import styles from "../Organizations.module.css";
import PublicOrganizationFeedback from "./PublicOrganizationFeedback";

type Program = { id: string; title: string; campaignType: string; location: string;
  startDate: string | null; endDate: string | null; publicStage: keyof typeof stages };
const stages = { PUBLISHED: "Đã công bố", RUNNING: "Đang triển khai", CLOSED: "Đã kết thúc", POSTPONED: "Tạm hoãn", CANCELLED: "Đã hủy",
  SUSPENDED: "Đang tạm dừng", TERMINATED: "Đã kết thúc sớm" };

export default function PublicOrganizationScreen({ id }: { id: string }) {
  const [org, setOrg] = useState<PublicOrganization>();
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    api<PublicOrganization>(`/api/organizations/public/${id}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOrg(data); })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) setMissing(true);
        else setFailed(true);
      });
    return () => controller.abort();
  }, [id, attempt]);

  return <LocalizedTree><main className={`ga-container ${styles.publicOrgPage}`}>
    <Link href="/organizations">← Danh bạ tổ chức</Link>
    {missing ? <p role="status">Không tìm thấy tổ chức công khai.</p>
      : failed ? <p role="alert">Chưa tải được thông tin tổ chức.{" "}
        <button className="secondary" type="button" onClick={() => setAttempt(attempt + 1)}>Tải lại</button></p>
      : org ? <>
        <header>
          <p>{organizationTypes[org.type] || "Tổ chức cộng đồng"} · <span data-public-translation="">{org.province}</span></p>
          <h1 translate="no">{org.name}</h1>
          <p>{org.status === "ACTIVE" ? "Đã được Give-AID duyệt" : "Từng đồng hành"}</p>
          <p data-public-translation="">{org.mission}</p>
        </header>
        <OrganizationPrograms id={id} />
        {org.status === "ACTIVE" && <PublicOrganizationFeedback id={id} />}
      </> : <p role="status">Đang tải thông tin tổ chức…</p>}
  </main></LocalizedTree>;
}

function OrganizationPrograms({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PageResult<Program>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setResult(undefined);
    api<PageResult<Program>>(`/api/campaigns/public/organization/${id}?page=${page}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, page, attempt]);

  return <section aria-labelledby="organization-programs" className={styles.publicOrgPrograms}>
    <h2 id="organization-programs">Chiến dịch và sự kiện đã công bố</h2>
    {failed ? <p role="alert">Chưa tải được chương trình của tổ chức.{" "}
      <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>Tải lại</button></p>
      : !result ? <p role="status">Đang tải danh sách chiến dịch…</p>
      : <>
        {result.items.length > 0 ? <ul>{result.items.map((item) => <li key={item.id}>
          <p>{campaignTypes[item.campaignType] ?? "Chương trình"} · {stages[item.publicStage]}</p>
          <h3><Link href={`/chien-dich/${item.id}`} data-public-translation="">{item.title}</Link></h3>
          <p>{[item.location, item.startDate && formatCampaignDate(item.startDate),
            item.endDate && item.endDate !== item.startDate && formatCampaignDate(item.endDate)].filter(Boolean).join(" · ")}</p>
          {item.publicStage === "CLOSED" && <Link href={`/chien-dich/${item.id}#ket-qua`}>Xem kết quả</Link>}
        </li>)}</ul> : <p>Tổ chức chưa có chương trình công khai.</p>}
        {(page > 1 || page * result.pageSize < result.totalCount) && <nav aria-label="Trang chương trình của tổ chức">
          <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
          <button type="button" className="secondary" disabled={page * result.pageSize >= result.totalCount}
            onClick={() => setPage(page + 1)}>Trang sau</button>
        </nav>}
      </>}
  </section>;
}
