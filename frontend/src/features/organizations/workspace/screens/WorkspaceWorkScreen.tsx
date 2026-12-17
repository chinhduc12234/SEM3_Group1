"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "../WorkspaceContext";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import type { PageResult } from "@/shared/api/pagination";
import CampaignStage from "@/features/campaigns/management/components/CampaignStage";
import { managementNextAction } from "@/features/campaigns/management/managementNextAction";
import type { CampaignRow } from "@/features/campaigns/management/campaignManagement";
import styles from "../Workspace.module.css";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import { ManagementAction, ManagementHeader, ManagementSections } from "@/features/campaigns/management/components/ManagementFlow";
import flow from "@/features/campaigns/management/components/ManagementFlow.module.css";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";

const queues = [
  { name: "Duyệt ý tưởng", role: "OWNER", status: "PENDING_CONCEPT_APPROVAL", path: "campaigns", next: "/workflow", action: "Xét duyệt ý tưởng", hint: "Xem đề xuất mới và quyết định có chuyển sang lập kế hoạch hay không." },
  { name: "Duyệt kế hoạch cuối", role: "OWNER", status: "PENDING_FINAL_REVIEW", path: "campaigns", next: "/workflow", action: "Xem và duyệt kế hoạch", hint: "Rà soát lịch, nhân sự và ngân sách trước khi duyệt." },
  { name: "Chờ công bố", role: "OWNER", status: "FINAL_APPROVED", path: "campaigns", next: "/workflow", action: "Mở bước công bố", hint: "Kế hoạch đã được duyệt và có thể công bố để nhận đăng ký, quyên góp." },
  { name: "Kế hoạch được phân công", role: "CAMPAIGN_MANAGER", status: "PLANNING", path: "campaigns", next: "/workflow", action: "Rà soát và gửi duyệt", hint: "Kiểm tra hai phần vận hành và ngân sách trước khi gửi Owner." },
  { name: "Chiến dịch đã công bố", role: "CAMPAIGN_MANAGER", status: "PUBLISHED", path: "campaigns", next: "/readiness", action: "Điều hành chương trình", hint: "Kiểm tra điều kiện bắt đầu hoặc mở tiến độ của các đội." },
  { name: "Lịch và phân công", role: "VOLUNTEER_COORDINATOR", status: "PUBLISHED", path: "operations", next: "", action: "Xem lịch, đội và nhóm", hint: "Mở lịch công việc theo ngày, xem người phụ trách và ghi nhận quân số." },
  { name: "Chuẩn bị vận hành", role: "VOLUNTEER_COORDINATOR", status: "PLANNING", path: "operations", next: "", action: "Lập lịch và phân công", hint: "Lập lịch, giao đội và xác nhận kế hoạch vận hành." },
  { name: "Theo dõi chi và quyên góp", role: "FINANCE_MANAGER", status: "PUBLISHED", path: "budget", next: "", action: "Xem và ghi chi thực tế", hint: "Theo dõi chi phí, tiền ủng hộ và hiện vật cho chương trình đã công bố." },
  { name: "Lập dự toán trước công bố", role: "FINANCE_MANAGER", status: "PLANNING", path: "budget", next: "", action: "Lập dự toán", hint: "Lập khoản chi dự kiến, nguồn vốn và cách tiếp nhận hỗ trợ." },
  { name: "Chương trình đã công bố", role: "OWNER", status: "PUBLISHED", path: "campaigns", next: "/readiness", action: "Kiểm tra và điều hành", hint: "Kiểm tra sẵn sàng hoặc theo dõi chương trình đã bắt đầu." },
] as const;

export default function WorkspaceWorkScreen() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const { user } = useAuth();
  const { locale, t } = useLocale();
  const dateFormat = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "UTC" });
  const allowed = useMemo(() => queues.filter((queue) => data.roles.includes(queue.role)), [data.roles]);
  const [name, setName] = useState<string>();
  const queue = allowed.find((item) => item.name === name) ?? allowed[0];
  const [page, setPage] = useState(1);
  const [output, setOutput] = useState<PageResult<CampaignRow>>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const root = `/organizations/${id}/manage`;

  useEffect(() => {
    if (!queue) return;
    const controller = new AbortController();
    setOutput(undefined);
    setError("");
    const load = (item: (typeof queues)[number], pageNumber: number, pageSize: string) => {
      const query = new URLSearchParams({ status: item.status, page: String(pageNumber), pageSize });
      if (item.role !== "OWNER") query.set("assignedRole", item.role);
      return api<PageResult<CampaignRow>>(`/api/campaigns/organization/${id}?${query}`, { signal: controller.signal });
    };
    load(queue, page, "15")
      .then(async (result) => {
        if (controller.signal.aborted) return;
        if (!name && page === 1 && !result.totalCount) {
          const alternatives = allowed.filter((item) => item !== queue && item.role === queue.role);
          const counts = await Promise.allSettled(alternatives.map((item) => load(item, 1, "1")));
          if (controller.signal.aborted) return;
          const index = counts.findIndex((count) => count.status === "fulfilled" && count.value.totalCount > 0);
          if (index >= 0) { setName(alternatives[index].name); return; }
        }
        setOutput(result);
      })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [allowed, id, name, queue, page, revision]);

  return <LocalizedTree><div className={styles.workDashboard}>
    <ManagementHeader title={data.roles.includes("OWNER") ? "Trung tâm phê duyệt" : "Việc của tôi"}
      description="Chọn loại công việc, rồi mở chương trình cần xử lý." />
    {!queue ? <p className="notice">Vai trò hiện tại không có hàng đợi chiến dịch. <Link href={root + "/members"}>Mở danh bạ nội bộ</Link></p>
      : <section data-ui="surface" className={styles.workPanel} aria-labelledby="work-queue">
        <ManagementSections items={allowed.map((item) => ({ key: item.name, title: item.name }))} value={queue.name}
          label="Loại công việc" onChange={(key) => { setName(key); setPage(1); }} />
        <header data-ui="lead" className={styles.workListHeading}>
          <div className={flow.sectionLead}><h2 id="work-queue">{queue.name}</h2><p>{queue.hint}</p></div>
          {output && <span role="status"><StatusPill tone={output.totalCount ? "info" : "neutral"}>{t(`${output.totalCount} hồ sơ`)}</StatusPill></span>}
        </header>
        {error && <p className="notice error" role="alert">{error} <button onClick={() => setRevision((value) => value + 1)}>Tải lại</button></p>}
        {!error && !output && <WorkspaceLoading>Đang tải công việc…</WorkspaceLoading>}
        {output && output.items.length === 0 && <div className={styles.workEmpty}>
          <WorkspaceEmpty compact title="Chưa có chương trình được giao ở mục này."
            detail={allowed.length > 1 ? "Chọn mục khác ở trên để xem các chương trình bạn có thể mở." : undefined} />
          <ManagementAction href={`${root}/${queue.path}`}>
            {t(queue.path === "budget" ? "Mở ngân sách và quyên góp" : queue.path === "operations"
              ? "Mở lịch và phân công" : "Mở danh sách chiến dịch và sự kiện")}
          </ManagementAction>
        </div>}
        {!!output?.items.length && <table className={flow.list} role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">Chương trình</th><th scope="col">Trạng thái</th><th scope="col">Ngày bắt đầu</th><th scope="col">Việc tiếp theo</th></tr></thead>
          <tbody role="rowgroup">{output.items.map((row) => {
          const details = `${root}/${queue.path}/${row.id}`;
          const openOnly = queue.path === "campaigns" && (row.legacyPublished ||
            (queue.status === "PENDING_CONCEPT_APPROVAL" && (!user || user.id === row.createdBy)));
          const next = queue.path === "campaigns" && !openOnly ? managementNextAction(row.status, {
            owner: data.roles.includes("OWNER"), manager: data.roles.includes("CAMPAIGN_MANAGER"),
            assigned: row.isAssigned, own: user?.id === row.createdBy,
          }, row.legacyPublished, row.managementStage) : undefined;
          const label = queue.path === "budget" && ["CLOSED", "CLOSEOUT_REVIEW"].includes(row.managementStage ?? "")
            ? "Xem ngân sách đã chốt" : queue.action;
          return <tr key={row.id} role="row">
            <th scope="row" role="rowheader" data-public-translation={row.status === "PUBLISHED" ? "" : undefined}>{row.title}</th>
            <td role="cell"><CampaignStage {...row} /></td>
            <td role="cell">{row.startDate ? <time dateTime={row.startDate}>{dateFormat.format(new Date(row.startDate + "T00:00:00Z"))}</time> : "—"}</td>
            <td role="cell"><div className={flow.rowActions}><ManagementAction href={openOnly ? details : details + (next?.suffix ?? queue.next)}>{t(openOnly ? "Mở hồ sơ" : next?.label ?? label)}</ManagementAction>
            {queue.path === "budget" && row.status === "PUBLISHED" &&
              <Link href={details + "?tab=donations"}>{t("Ủng hộ và tiếp nhận")}</Link>}
            {queue.path === "campaigns" && queue.next && !openOnly && <Link href={details}>Xem hồ sơ</Link>}
            </div></td>
          </tr>;
        })}</tbody></table>}
        {output && output.totalCount > output.pageSize && <nav className={styles.workPagination} aria-label="Phân trang công việc">
          <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
          <span>Trang {page}</span>
          <button className="secondary" disabled={page * output.pageSize >= output.totalCount} onClick={() => setPage(page + 1)}>Trang sau</button>
        </nav>}
      </section>}
  </div></LocalizedTree>;
}
