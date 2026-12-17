"use client";

import { DashboardHeading } from "@/shared/dashboard/DashboardUI";
import { toast } from "@/shared/ui/feedback";
import { Button } from "antd";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import styles from "./CatalogScreen.module.css";

const catalogs = {
  causes: { title: "Chủ đề chiến dịch", description: "Quản lý các chủ đề dùng khi tạo chiến dịch hoặc sự kiện." },
  "volunteer-groups": { title: "Loại nhóm tình nguyện", description: "Quản lý các loại nhóm dùng trong kế hoạch vận hành." },
  "budget-categories": { title: "Hạng mục ngân sách", description: "Quản lý các hạng mục dùng trong dự toán và khi ghi chi phí phát sinh." },
  "measurement-units": { title: "Đơn vị tính", description: "Quản lý đơn vị dùng cho khoản chi và hiện vật tiếp nhận." },
  "funding-types": { title: "Loại nguồn vốn", description: "Quản lý cách phân loại các nguồn vốn trong dự toán." },
} as const;

export type CatalogKind = keyof typeof catalogs;
type Entry = { code: string; name: string; isActive: boolean; version: string };
type CatalogPage = { items: Entry[]; totalCount: number; page: number; pageSize: number };
type Editor = { code: string; name: string; version?: string };
type PendingChange = { type: "archive" | "restore"; item: Entry };

export default function CatalogScreen({ kind }: { kind: CatalogKind }) {
  const { t } = useLocale();
  const endpoint = `/api/campaigns/catalogs/${kind}/entries`;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<CatalogPage>();
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [actionError, setActionError] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [pending, setPending] = useState<PendingChange>();
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const editorRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (pending && !dialog.current?.open) dialog.current?.showModal();
  }, [pending]);

  useEffect(() => {
    const controller = new AbortController();
    const args = new URLSearchParams({ page: String(page), pageSize: String(pageSize), search: query, status });
    setLoading(true);
    setListError("");
    api<CatalogPage>(endpoint + "?" + args, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil(data.totalCount / data.pageSize));
        if (page > last) setPage(last);
        else setResult(data);
      })
      .catch((error: Error) => { if (!controller.signal.aborted) setListError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, page, pageSize, query, status, revision]);

  function openEditor(item?: Entry) {
    setActionError("");
    setEditor(item ?? { code: "", name: "" });
    requestAnimationFrame(() => editorRef.current?.querySelector<HTMLInputElement>("input:not([readonly])")?.focus());
  }

  function prepareChange(type: PendingChange["type"], item: Entry) {
    setPending({ type, item });
    setActionError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setBusy(true);
    setActionError("");
    try {
      await api(editor.version ? `${endpoint}/${editor.code}` : endpoint, {
        method: editor.version ? "PUT" : "POST",
        body: JSON.stringify(editor.version
          ? { name: editor.name, version: editor.version }
          : { name: editor.name, code: editor.code.toUpperCase() }),
      });
      setEditor(undefined);
      setRevision((value) => value + 1);
      toast.success(t("Đã lưu mục danh mục."));
    } catch (error) {
      setActionError((error as Error).message);
      if (error instanceof ApiError && error.status === 409) setRevision((value) => value + 1);
    } finally { setBusy(false); }
  }

  async function changeStatus() {
    if (!pending || busy) return;
    const { type, item } = pending;
    const path = `${endpoint}/${item.code}`;
    setBusy(true);
    setActionError("");
    try {
      if (type === "archive")
        await api(path + "?" + new URLSearchParams({ version: item.version }), { method: "DELETE" });
      else
        await api(path + "/restore", { method: "POST", body: JSON.stringify({ version: item.version }) });
      dialog.current?.close();
      setPending(undefined);
      setRevision((value) => value + 1);
      toast.success(t(type === "archive" ? "Đã ngừng sử dụng mục này." : "Đã khôi phục mục này."));
    } catch (error) {
      setActionError((error as Error).message);
      if (error instanceof ApiError && error.status === 409) setRevision((value) => value + 1);
    } finally { setBusy(false); }
  }

  const pages = result ? Math.max(1, Math.ceil(result.totalCount / result.pageSize)) : 1;
  return <section className={styles.catalog}>
    <DashboardHeading title={t("Danh mục dùng chung")} />
    <nav aria-label={t("Danh mục dùng chung")} data-ui="tabs" className={styles.tabs}>
      {Object.entries(catalogs).map(([key, tab]) =>
        <Link key={key} href={`/admin/catalogs?tab=${key}`} aria-current={key === kind ? "page" : undefined}>
          {t(tab.title)}
        </Link>)}
    </nav>
    <div data-ui="surface" className={styles.panel}>
      <header className={styles.sectionHeading}>
        <div><h2>{t(catalogs[kind].title)}</h2><p>{t(catalogs[kind].description)}</p></div>
        <Button type="primary" disabled={busy || !!editor} onClick={() => openEditor()}>＋ {t("Thêm mục")}</Button>
      </header>
      {editor && <form ref={editorRef} onSubmit={submit} className={styles.editor} aria-label={t(editor.version ? "Sửa mục danh mục" : "Thêm mục danh mục")}>
        <h3>{t(editor.version ? "Sửa mục danh mục" : "Thêm mục danh mục")}</h3>
        <div className={styles.fields}>
          <label>{t("Mã")}<input name="code" maxLength={40} pattern="[A-Za-z][A-Za-z0-9_]*"
            value={editor.code} required readOnly={!!editor.version}
            onChange={(event) => setEditor({ ...editor, code: event.target.value.toUpperCase() })} /></label>
          <label>{t("Tên hiển thị")}<input name="name" required maxLength={kind === "measurement-units" ? 40 : 120} value={editor.name}
            onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
        </div>
        {!editor.version && <p className={styles.caption}>{t("Mã bắt đầu bằng chữ cái và chỉ chứa chữ, số hoặc dấu gạch dưới.")}</p>}
        {actionError && !pending && <p role="alert" className="notice error">{actionError}</p>}
        <div className={styles.actions}>
          <button type="submit" className="primary" disabled={busy || !editor.name.trim()}>{t("Lưu")}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setEditor(undefined)}>{t("Hủy")}</button>
        </div>
      </form>}
      <form data-ui="filters" className={styles.filters} onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(search.trim()); }}>
        <label>{t("Tìm theo mã hoặc tên")}<input type="search" value={search} maxLength={120}
          onChange={(event) => { setSearch(event.target.value); if (!event.target.value) { setQuery(""); setPage(1); } }} /></label>
        <label>{t("Trạng thái")}<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="all">{t("Tất cả")}</option><option value="active">{t("Đang sử dụng")}</option>
          <option value="archived">{t("Ngừng sử dụng")}</option>
        </select></label>
        <button type="submit" className="secondary">{t("Tìm kiếm")}</button>
      </form>
      {listError && <p role="alert" className="notice error">{listError} <button type="button" className="secondary"
        onClick={() => setRevision((value) => value + 1)}>{t("Tải lại")}</button></p>}
      <div data-ui="scroll" className={styles.tableWrap} aria-busy={loading} tabIndex={0} role="region" aria-label={t(catalogs[kind].title)}>
        <table role="table">
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{t("Mã")}</th><th role="columnheader" scope="col">{t("Tên hiển thị")}</th>
            <th role="columnheader" scope="col">{t("Trạng thái")}</th><th role="columnheader" scope="col">{t("Thao tác")}</th></tr></thead>
          <tbody role="rowgroup">
            {loading && <tr role="row"><td colSpan={4} role="cell"><span role="status">{t("Đang tải danh mục…")}</span></td></tr>}
            {!loading && !listError && !result?.items.length && <tr role="row"><td colSpan={4} role="cell">{t("Không có mục phù hợp.")}</td></tr>}
            {!loading && !listError && result?.items.map((item) => <tr role="row" className={styles.catalogRow} key={item.code}>
              <td role="cell"><code>{item.code}</code></td><td role="cell">{item.name}</td>
              <td role="cell"><StatusPill tone={item.isActive ? "positive" : "neutral"}>{t(item.isActive ? "Đang sử dụng" : "Ngừng sử dụng")}</StatusPill></td>
              <td role="cell"><div className={styles.actions}>
                <button className="secondary" type="button" disabled={busy || !!editor}
                  aria-label={t("Sửa mục danh mục") + " " + item.name} onClick={() => openEditor(item)}>{t("Sửa")}</button>
                <button className="quiet" type="button" disabled={busy || !!editor}
                  aria-label={t(item.isActive ? "Ngừng sử dụng" : "Khôi phục") + " " + item.name}
                  onClick={() => prepareChange(item.isActive ? "archive" : "restore", item)}>
                  {t(item.isActive ? "Ngừng sử dụng" : "Khôi phục")}
                </button>
              </div></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <footer className={styles.pagination} aria-label={t("Phân trang")}>
        <label>{t("Số mục mỗi trang")}<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
          {[5, 10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
        <div className={styles.actions}>
          <button className="secondary" type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>{t("Trước")}</button>
          <span>{t("Trang")} {page}/{pages} · {result?.totalCount ?? 0} {t("mục")}</span>
          <button className="secondary" type="button" disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)}>{t("Sau")}</button>
        </div>
      </footer>
    </div>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="catalog-confirm-title"
      onClose={() => setPending(undefined)} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      {pending && <>
        <h2 id="catalog-confirm-title">{t(pending.type === "archive" ? "Ngừng sử dụng" : "Khôi phục")} · {pending.item.name}</h2>
        <p>{t(pending.type === "archive"
          ? "Mục này sẽ ẩn khỏi lựa chọn mới. Các hồ sơ đã dùng mục này vẫn giữ nguyên."
          : "Mục này sẽ xuất hiện trở lại trong các lựa chọn mới.")}</p>
        {actionError && <p role="alert" className="notice error">{actionError}</p>}
        <div className={styles.actions}>
          <button type="button" className="primary" disabled={busy} onClick={() => void changeStatus()}>{t("Xác nhận")}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>{t("Hủy")}</button>
        </div>
      </>}
    </dialog>
  </section>;
}
