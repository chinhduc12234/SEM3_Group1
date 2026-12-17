"use client";
import { toast } from "@/shared/ui/feedback";
import { Button, Empty } from "antd";

import Link from "next/link";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import styles from "./FileIncidentsScreen.module.css";

type Incident = {
  id: string;
  service: string;
  kind: string;
  recordId: string;
  scopeId: string | null;
  replacePath: string | null;
  detectedAt: string;
  resolved: boolean;
  resolution?: "REPLACED" | "REMOVED" | null;
};
type Result = { items: Incident[]; total: number; pageSize: number };

const services: Record<string, string> = {
  campaign: "Chiến dịch", identity: "Tài khoản", organization: "Tổ chức",
};
const kinds: Record<string, string> = {
  avatar: "Ảnh đại diện", COVER: "Ảnh bìa", GALLERY: "Ảnh thư viện",
  DOCUMENT: "Tài liệu chiến dịch", FUNDRAISING_QR: "Ảnh QR", ACTIVITY_REPORT: "Ảnh báo cáo",
  TEAM_ACTIVITY_PROOF: "Minh chứng của đội", TEAM_EXPENSE_PROOF: "Chứng từ chi phí",
  "application-document": "Hồ sơ pháp lý", "legal-change-document": "Tài liệu thay đổi pháp lý",
  "archived-document": "Tài liệu lưu trữ", "workspace-logo": "Logo tổ chức",
  "workspace-cover": "Ảnh bìa tổ chức", "personnel-photo": "Ảnh nhân sự",
};

export default function FileIncidentsScreen({ admin = false }: { admin?: boolean }) {
  const [service, setService] = useState("");
  const [scopeInput, setScopeInput] = useState("");
  const [scope, setScope] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (service) query.set("service", service);
    if (scope) query.set("scope", scope);
    setData(null);
    setError("");
    api<Result>(`/api/auth/file-incidents/${admin ? "admin" : "mine"}?${query}`, { signal: controller.signal })
      .then(setData)
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [admin, service, scope, page, reload]);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setScope(scopeInput.trim());
  }

  async function replaceAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const body = new FormData();
    body.set("avatar", file);
    setBusy(true);
    setMessage("");
    try {
      await api("/api/auth/profile/avatar", { method: "PUT", body });
      window.dispatchEvent(new Event("giveaid-profile-avatar-updated"));
      toast.success("Đã thay ảnh đại diện.");
      setReload((value) => value + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Chưa thay được ảnh đại diện. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LocalizedTree>
      <section data-ui="files" className={styles.panel}>
        <h1>{admin ? "Tệp bị chặn" : "Thông báo về tệp"}</h1>
        {admin && <form data-ui="filters" className={styles.filters} onSubmit={filter}>
          <label>Nguồn tệp <select value={service} onChange={(event) => { setService(event.target.value); setPage(1); }}>
            <option value="">Tất cả</option>
            {Object.entries(services).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select></label>
          <label>Mã hồ sơ <input value={scopeInput} onChange={(event) => setScopeInput(event.target.value)}
            pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" /></label>
          <Button type="primary" htmlType="submit">Lọc</Button>
        </form>}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>Thử lại</button></p>}
        {!error && !data && <p role="status">Đang tải…</p>}
        {data && !data.items.length && <Empty description={null} image={Empty.PRESENTED_IMAGE_SIMPLE}>Chưa có tệp nào được ghi nhận.</Empty>}
        {data && data.items.length > 0 && <ul className={styles.list}>
          {data.items.map((row) => <li key={row.id}>
            <div>
              <strong>{kinds[row.kind] || row.kind}</strong>
              <p>{services[row.service]} · {new Date(row.detectedAt).toLocaleString("vi-VN")}</p>
              <p>{row.resolution === "REMOVED" ? "Đã xóa tệp"
                : row.resolved ? "Đã thay bằng tệp khác" : "Đã chặn sau khi kiểm tra an toàn"}</p>
              {admin && <p>Mã hồ sơ <code>{row.scopeId || row.recordId}</code><br />Mã tệp <code>{row.recordId}</code></p>}
            </div>
            {!admin && row.replacePath && !row.resolved &&
              (row.kind === "avatar" ? <label className={styles.upload}>Chọn ảnh thay thế
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={replaceAvatar} />
              </label> : <Link href={row.replacePath}>Mở hồ sơ xử lý</Link>)}
          </li>)}
        </ul>}
        {data && data.total > data.pageSize && <nav data-ui="filters" className={styles.filters} aria-label="Phân trang tệp bị chặn">
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
          <span>Trang {page} / {Math.ceil(data.total / data.pageSize)}</span>
          <button type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
        </nav>}
      </section>
    </LocalizedTree>
  );
}
