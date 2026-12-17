"use client";
import campaignStyles from "@/features/campaigns/Campaigns.module.css";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { CampaignListItem, campaignTypes, causes } from "@/features/campaigns/types/campaigns";
import type { PageResult } from "@/shared/api/pagination";
import CampaignLocalizedTree from "@/features/campaigns/components/CampaignLocalizedTree";
import { useCampaignCauses } from "@/features/campaigns/hooks/useCampaignCauses";

import NearbyCampaigns from "../components/NearbyCampaigns";

const fallbackCover = "/images/organization-outreach.png";

export default function CampaignDirectoryScreen() {
  const catalog = useCampaignCauses();
  const causeOptions = catalog.loading || catalog.failed
    ? Object.entries(causes).map(([code, name]) => ({ code, name }))
    : catalog.items;
  const [data, setData] = useState<PageResult<CampaignListItem> | null>(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState({ search: "", cause: "" });
  const [error, setError] = useState("");
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let active = true;
    setError("");
    setData(null);
    const timer = setTimeout(() => {
      api<PageResult<CampaignListItem>>(
        `/api/campaigns?page=${page}&search=${encodeURIComponent(filter.search)}&cause=${encodeURIComponent(filter.cause)}`,
      )
        .then((result) => {
          if (active) setData(result);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, filter]);
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    setPage(1);
    setFilter({
      search: String(values.get("search") || "").trim(),
      cause: String(values.get("cause") || ""),
    });
  }
  return (
    <CampaignLocalizedTree>
      <main className={campaignStyles.page}>
        <header className={campaignStyles.intro}>
          <div className={`${campaignStyles.container} ${campaignStyles.introGrid}`}>
            <div>
              <p className={campaignStyles.eyebrow}>
                <span /> NHỮNG ĐIỀU TỐT ĐẸP ĐANG DIỄN RA
              </p>
              <h1>
                Mỗi chiến dịch,
                <br />
                <em>một cơ hội sẻ chia.</em>
              </h1>
            </div>
            <div className={campaignStyles.introCopy}>
              <span className={campaignStyles.introMark}>✳</span>
              <p>
                Phía sau mỗi chiến dịch là một câu chuyện, một cộng đồng và những người đang cùng
                nhau hành động. Hãy dành một chút thời gian tìm hiểu hành trình mà bạn muốn đồng
                hành.
              </p>
              <a href="#gan-ban">
                Tìm chương trình gần bạn <span aria-hidden="true">↓</span>
              </a>
            </div>
          </div>
          <div className={`${campaignStyles.introBottom} ${campaignStyles.container}`}>
            <span>GIVE-AID / CỘNG ĐỒNG</span>
            <span>CÙNG NHAU TẠO NÊN THAY ĐỔI</span>
          </div>
        </header>
        <NearbyCampaigns />
        <section className={`${campaignStyles.container} ${campaignStyles.explore}`} id="kham-pha">
          <div className={campaignStyles.sectionHeading}>
            <div>
              <p className={campaignStyles.eyebrow}>
                <span /> KHÁM PHÁ & ĐỒNG HÀNH
              </p>
              <h2>
                Những câu chuyện
                <br />
                <em>cần bạn chung tay.</em>
              </h2>
            </div>
            <p>
              Mỗi hành động đều bắt đầu từ sự quan tâm. Tìm một chiến dịch gần gũi với điều bạn tin
              tưởng và tìm hiểu thêm về những người được hỗ trợ.
            </p>
          </div>
          <form className={campaignStyles.search} onSubmit={search}>
            <label>
              Tìm kiếm chiến dịch
              <input
                name="search"
                value={filter.search}
                onChange={(e) => {
                  setPage(1);
                  setData(null);
                  setFilter((current) => ({ ...current, search: e.target.value }));
                }}
                maxLength={200}
                placeholder="Tên chiến dịch bạn quan tâm…"
              />
            </label>
            <label>
              Danh mục
              <select
                name="cause"
                value={filter.cause}
                onChange={(e) => {
                  setPage(1);
                  setData(null);
                  setFilter((current) => ({ ...current, cause: e.target.value }));
                }}
              >
                <option value="">Tất cả lĩnh vực</option>
                {causeOptions.map(({ code, name }) => (
                  <option value={code} key={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">
              Tìm chiến dịch <span aria-hidden="true">↗</span>
            </button>
          </form>
          <div className={campaignStyles.resultsHeading}>
            <div>
              <span>CHIẾN DỊCH CỘNG ĐỒNG</span>
              <h3>Chiến dịch đã công bố</h3>
            </div>
            {data && <p>{data.totalCount + " chiến dịch"}</p>}
          </div>
          {error && (
            <p className={campaignStyles.state} role="alert">
              {error}
            </p>
          )}
          {!data && !error && (
            <p className={campaignStyles.state} role="status">
              Đang tải các chiến dịch…
            </p>
          )}
          {data?.items.length === 0 && (
            <p className={campaignStyles.state}>
              Chưa có chiến dịch phù hợp. Hãy thử một từ khóa hoặc danh mục khác.
            </p>
          )}
          <div className={campaignStyles.grid}>
            {data?.items.map((campaign, index) => (
              <article className={campaignStyles.card} key={campaign.id}>
                <Link
                  className={campaignStyles.cardImage}
                  href={`/chien-dich/${campaign.id}`}
                  aria-label={`Xem chi tiết ${campaign.title}`}
                  data-public-translation="attributes"
                >
                  <img
                    src={!campaign.coverMediaId || failedCovers[campaign.id]
                      ? fallbackCover
                      : campaign.coverMediaId
                      ? `/api/campaigns/${campaign.id}/media/${campaign.coverMediaId}`
                      : fallbackCover}
                    alt={campaign.coverMediaId && !failedCovers[campaign.id]
                      ? `Ảnh đại diện chiến dịch ${campaign.title}`
                      : `Ảnh minh họa cho chiến dịch ${campaign.title}`}
                    loading={index === 0 ? "eager" : "lazy"}
                    onError={() => setFailedCovers((current) => ({ ...current, [campaign.id]: true }))}
                  />
                  {(!campaign.coverMediaId || failedCovers[campaign.id]) &&
                    <span className={campaignStyles.imageFallbackLabel} data-public-translation="">Ảnh minh họa</span>}
                  <span className={campaignStyles.cardCategory}>
                    {catalog.label(campaign.cause)}
                  </span>
                </Link>
                <div className={campaignStyles.cardBody}>
                  <div className={campaignStyles.cardMeta}>
                    <span data-public-translation="">{campaign.location}</span>
                    <span>{campaignTypes[campaign.campaignType ?? "CAMPAIGN"]}</span>
                    {campaign.lifecycleStatus && <strong>{campaign.lifecycleStatus === "CANCELLED" ? "Đã hủy" : "Tạm hoãn"}</strong>}
                  </div>
                  <h3 data-public-translation="">
                    <Link href={`/chien-dich/${campaign.id}`}>{campaign.title}</Link>
                  </h3>
                  <p className={campaignStyles.cardDescription} data-public-translation="">{campaign.description}</p>
                  <div className={campaignStyles.cardGoals}>
                    {campaign.goalAmount > 0 && <div>
                      <span>Mục tiêu quyên góp</span>
                      <strong>
                        {campaign.goalAmount.toLocaleString("vi-VN")} <small>VNĐ</small>
                      </strong>
                    </div>}
                    {campaign.volunteerTarget > 0 && <div>
                      <span>Số tình nguyện viên cần</span>
                      <strong>
                        {campaign.volunteerTarget} <small>người</small>
                      </strong>
                    </div>}
                  </div>
                  <Link className={campaignStyles.readMore} href={`/chien-dich/${campaign.id}`}>
                    Xem chi tiết <span aria-hidden="true">↗</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
          {data && data.totalCount > 0 && (
            <div className={campaignStyles.pagination}>
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                ← Trang trước
              </button>
              <span>Trang {page}</span>
              <button disabled={page * 20 >= data.totalCount} onClick={() => setPage((p) => p + 1)}>
                Trang sau →
              </button>
            </div>
          )}
        </section>
        <aside className={campaignStyles.endnote}>
          <div className={campaignStyles.container}>
            <p className={campaignStyles.eyebrow}>
              <span /> CÙNG NHAU SẺ CHIA
            </p>
            <h2>
              Một sự quan tâm nhỏ
              <br />
              <em>có thể đi rất xa.</em>
            </h2>
            <p>
              Đằng sau mỗi con số là những con người và câu chuyện. Cùng tìm hiểu, kết nối và lan
              tỏa điều tốt đẹp theo cách của bạn.
            </p>
            <Link href="/cach-tham-gia">
              Tìm hiểu cách tham gia <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </aside>
      </main>
    </CampaignLocalizedTree>
  );
}
