"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useEffect, useState } from "react";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { formatCampaignDate } from "@/features/campaigns/formatCampaignDate";
import { ActivityList, ActivityPager } from "../components/AccountActivity";

type Saved = { id: string; title: string; location: string; startDate: string | null; endDate: string | null };

function SavedList() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<PageResult<Saved>>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<PageResult<Saved>>(`/api/campaigns/saved?page=${page}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (page > 1 && !data.items.length) setPage(Math.max(1, Math.ceil(data.totalCount / data.pageSize)));
        else setResult(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Chưa tải được chiến dịch đã lưu."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);

  async function remove(id: string) {
    setError("");
    setBusy(true);
    try {
      await api<void>(`/api/campaigns/saved/${id}`, { method: "DELETE" });
      toast.success("Đã bỏ lưu chiến dịch.");
      setLoading(true);
      setRevision((value) => value + 1);
    } catch { setError("Chưa bỏ lưu được chiến dịch."); }
    finally { setBusy(false); }
  }

  return <LocalizedTree><ActivityList title="Chiến dịch đã lưu">
    <Link href="/chien-dich">Khám phá các chiến dịch</Link>
    {loading && <p role="status">Đang tải chiến dịch đã lưu…</p>}
    {error && <p role="alert">{error} <button type="button" className="secondary"
      onClick={() => setRevision((value) => value + 1)}>Tải lại</button></p>}
    {!loading && result && !result.items.length && <p>Bạn chưa lưu chiến dịch hoặc sự kiện nào.</p>}
    {result?.items.map((item) => <article key={item.id}>
      <h3><Link href={`/chien-dich/${item.id}`} data-public-translation="">{item.title}</Link></h3>
      <p>{[item.location, item.startDate && formatCampaignDate(item.startDate),
        item.endDate && item.endDate !== item.startDate && formatCampaignDate(item.endDate)].filter(Boolean).join(" · ")}</p>
      <button className="secondary" type="button" disabled={busy || loading} onClick={() => remove(item.id)}>Bỏ lưu</button>
    </article>)}
    {result && <ActivityPager page={page} next={page * result.pageSize < result.totalCount}
      disabled={busy || loading} onChange={setPage} />}
  </ActivityList></LocalizedTree>;
}

export default function AccountSavedCampaignsScreen() {
  const { user } = useAuth();
  return <Protected><SavedList key={user?.id} /></Protected>;
}
