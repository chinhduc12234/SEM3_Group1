"use client";

import Link from "next/link";
import { ArrowRightOutlined, CompassOutlined, EnvironmentOutlined, GlobalOutlined, LoadingOutlined, SafetyOutlined } from "@ant-design/icons";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { formatCampaignDate } from "../formatCampaignDate";
import { useAddressUnits } from "../hooks/useAddressUnits";
import { campaignTypes } from "../types/campaigns";
import { provinceFromPosition } from "../nearbyLocation";
import { addressDisplayName } from "../addressDisplayName";
import styles from "./NearbyCampaigns.module.css";

const northwest = [11, 12, 14, 15];
const preference = "giveaid:nearby-area";
const fallbackCover = "/images/organization-outreach.png";
type Day = { date: string; title: string; location: string; province: string | null; groupIds: string[];
  mapPin: { latitude: number; longitude: number } | null };
type NearbyCampaign = { id: string; title: string; campaignType: string; coverMediaId: string | null;
  location: string; startDate: string | null; days: Day[] };
type Candidate = NearbyCampaign & { registrationOpen: boolean | null };
type Results = { items: Candidate[]; hasMore: boolean; partial: boolean };
type NearbyResponse = { items: NearbyCampaign[]; hasMore: boolean };
type Availability = { groups: { canRegister: boolean }[] };

export default function NearbyCampaigns() {
  const { t, locale } = useLocale();
  const provinces = useAddressUnits("/v2/");
  const [area, setArea] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Results | null>(null);
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [located, setLocated] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});
  const locationRequest = useRef<AbortController | null>(null);
  const selected = provinces.items.find((item) => String(item.code) === area);
  const provinceNameKey = area === "northwest"
    ? provinces.items.filter((item) => northwest.includes(item.code)).map((item) => item.name).join("\u001f")
    : selected?.name ?? "";

  useEffect(() => {
    try { setArea(localStorage.getItem(preference) ?? ""); } catch { /* Storage is optional. */ }
    return () => locationRequest.current?.abort();
  }, []);

  function choose(value: string, fromPosition = false) {
    locationRequest.current?.abort();
    setLocating(false);
    setLocationError("");
    setLocated(fromPosition);
    setArea(value);
    setPage(1);
    try {
      if (value) localStorage.setItem(preference, value);
      else localStorage.removeItem(preference);
    } catch { /* Storage is optional. */ }
  }

  async function usePosition() {
    setLocationError("");
    setLocated(false);
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocationError("Trình duyệt chưa hỗ trợ định vị ở đây. Hãy chọn tỉnh hoặc vùng.");
      return;
    }
    const request = new AbortController();
    locationRequest.current?.abort();
    locationRequest.current = request;
    setLocating(true);
    try {
      const match = await provinceFromPosition(provinces.items, navigator.geolocation, request.signal);
      if (request.signal.aborted) return;
      if (match) choose(String(match.code), true);
      else setLocationError("Chưa xác định được tỉnh từ vị trí của bạn. Hãy chọn tỉnh hoặc vùng.");
    } catch (error) {
      if (!request.signal.aborted) {
        setLocationError(typeof error === "object" && error !== null && "code" in error && error.code === 1
          ? "Bạn chưa cấp quyền vị trí. Hãy chọn tỉnh hoặc vùng."
          : "Chưa lấy được vị trí của bạn. Hãy chọn tỉnh hoặc vùng.");
      }
    } finally {
      if (!request.signal.aborted) setLocating(false);
    }
  }

  useEffect(() => {
    setResult(null);
    setFailed(false);
    if (!area || !(area === "online" || area === "northwest" || /^[1-9]\d?$/.test(area))) return;
    const controller = new AbortController();
    const options = new URLSearchParams({ page: String(page) });
    if (area === "online") options.set("online", "true");
    else for (const code of area === "northwest" ? northwest : [Number(area)]) options.append("province", String(code));
    for (const name of provinceNameKey.split("\u001f").filter(Boolean)) options.append("provinceName", name);

    async function load() {
      const response = await api<NearbyResponse>(`/api/campaigns/nearby?${options}`, { signal: controller.signal });
      const checked = await Promise.allSettled(response.items.map(async (item) => {
        try {
          const { groups } = await api<Availability>(`/api/volunteers/campaigns/${item.id}/availability`,
            { signal: controller.signal });
          return groups.some((group) => group.canRegister);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return false;
          throw error;
        }
      }));
      if (controller.signal.aborted) return;
      setResult({ hasMore: response.hasMore, partial: checked.some((item) => item.status === "rejected"), items:
        response.items.map((item, index) => ({ ...item, registrationOpen:
          checked[index].status === "fulfilled" ? checked[index].value : null })) });
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [area, page, attempt, provinceNameKey]);

  const areaName = area === "online" ? t("Trực tuyến") : area === "northwest" ? t("Tây Bắc") : selected && addressDisplayName(selected.name, locale);
  return <section id="gan-ban" className={styles.section} aria-labelledby="nearby-title">
    <div className={styles.container}>
      <div className={styles.finder} data-locating={locating}>
        <div className={styles.intro}>
          <div><span className={styles.eyebrow}>{t("KHÁM PHÁ THEO KHU VỰC")}</span>
            <h2 id="nearby-title">{t("Chiến dịch gần bạn")}</h2>
            <p>{t("Xem tất cả chiến dịch đã công bố theo vị trí của bạn hoặc khu vực đã chọn.")}</p>
          </div>
          <span className={styles.introMark} aria-hidden="true"><EnvironmentOutlined /></span>
        </div>
        <div className={styles.controls}>
          <div className={styles.areaField}>
            <label className={styles.areaLabel} htmlFor="nearby-area">{t("Khu vực muốn tham gia")}</label>
            <span className={styles.selectWrap}>
              <EnvironmentOutlined aria-hidden="true" />
              <select id="nearby-area" value={area} onChange={(event) => choose(event.target.value)}>
                <option value="">{t("Chọn tỉnh hoặc vùng")}</option>
                <option value="northwest">{t("Tây Bắc")}</option>
                <option value="online">{t("Sự kiện trực tuyến")}</option>
                {area && !selected && /^[1-9]\d?$/.test(area) && <option value={area}>{t("Tỉnh đã chọn")}</option>}
                <optgroup label={t("Tỉnh, thành phố")}>
                  {provinces.items.map((province) => <option value={province.code} key={province.code} translate="no">{addressDisplayName(province.name, locale)}</option>)}
                </optgroup>
              </select>
            </span>
          </div>
          <button type="button" className={styles.locate} onClick={usePosition}
            disabled={locating || !provinces.items.length} aria-busy={locating} aria-describedby="nearby-location-privacy">
            {locating ? <LoadingOutlined /> : <CompassOutlined />}
            {t(locating ? "Đang xác định tỉnh…" : "Vị trí của tôi")}
          </button>
          <small id="nearby-location-privacy" className={styles.privacy}>
            <SafetyOutlined aria-hidden="true" />
            {t("Chỉ dùng vị trí để chọn tỉnh; Give-AID không lưu tọa độ của bạn.")}
          </small>
          <div className={styles.locationFeedback} aria-live="polite">
            {locationError && <p className={styles.warning}>{t(locationError)}</p>}
            {located && areaName && <p className={styles.located}><EnvironmentOutlined /> <bdi>{areaName}</bdi></p>}
          </div>
          {provinces.error && <p className={styles.warning} role="status">{t("Chưa tải được danh sách tỉnh, thành phố.")} {" "}
            <button type="button" className="secondary" onClick={provinces.retry}>{t("Tải lại")}</button></p>}
        </div>
      </div>
      {area && !result && !failed && <div className={styles.notice} role="status">
        <LoadingOutlined /> {t("Đang tìm chiến dịch trong khu vực…")}
      </div>}
      {failed && <div className={styles.notice} role="alert">{t("Chưa tải được chiến dịch trong khu vực.")} {" "}
        <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>{t("Tải lại")}</button></div>}
      {result && <>
        <div className={styles.resultsHeading}>
          <div><span className={styles.eyebrow}>{t("DANH SÁCH KHU VỰC")}</span>
            <h3>{t("Chiến dịch đã công bố")}</h3></div>
          <span className={styles.count}>{t("{0} chiến dịch").replace("{0}", String(result.items.length))}</span>
        </div>
        {result.partial && <p className={styles.notice} role="status">{t("Một số trạng thái đăng ký chưa tải được.")} {" "}
          <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>{t("Tải lại")}</button></p>}
        {result.items.length ? <ul className={styles.cards}>{result.items.map((item) => {
          const day = item.days[0];
          return <li key={item.id}>
            <div className={styles.coverWrap}>
              <img loading="lazy" alt={item.coverMediaId && !failedCovers[item.id]
                ? t("Ảnh đại diện chiến dịch {0}").replace("{0}", item.title)
                : t("Ảnh minh họa cho chiến dịch {0}").replace("{0}", item.title)}
                src={item.coverMediaId && !failedCovers[item.id]
                  ? `/api/campaigns/${item.id}/media/${item.coverMediaId}` : fallbackCover}
                onError={() => setFailedCovers((current) => ({ ...current, [item.id]: true }))} />
              {(!item.coverMediaId || failedCovers[item.id]) && <span className={styles.imageFallbackLabel}>{t("Ảnh minh họa")}</span>}
            </div>
            <div>
              <p className={styles.cardMeta}>{t(campaignTypes[item.campaignType] ?? "Chương trình")}
                <span className={item.registrationOpen ? styles.openStatus : styles.closedStatus}>
                  {item.registrationOpen === null ? t("Chưa xác định đăng ký") : t(item.registrationOpen ? "Đang mở đăng ký" : "Đã đóng đăng ký")}
                </span>
              </p>
              <h3 data-public-translation="">{item.title}</h3>
              {(day?.title || item.startDate) && <p className={styles.dateLine} data-public-translation="">
                {day?.title || t("Ngày bắt đầu")}{item.startDate && <> · {formatCampaignDate(day?.date ?? item.startDate)}</>}
              </p>}
              <p className={styles.cardLocation}>
                {area === "online" ? <GlobalOutlined /> : <EnvironmentOutlined />}
                {area === "online" ? t("Trực tuyến") : day?.location || day?.province || item.location || areaName}
              </p>
              <Link className={styles.detailsLink} href={`/chien-dich/${item.id}`}>{t("Xem chi tiết")} <ArrowRightOutlined /></Link>
              {day?.mapPin && <a href={`https://www.google.com/maps/search/?api=1&query=${day.mapPin.latitude},${day.mapPin.longitude}`}
                target="_blank" rel="noreferrer">{t("Xem bản đồ")}</a>}
            </div>
          </li>;
        })}</ul> : <div className={styles.empty} role="status">
          <span className={styles.emptyIcon} aria-hidden="true"><CompassOutlined /></span>
          <div>{areaName && <strong>{areaName}</strong>}
            <p>{t("Chưa có chiến dịch đã công bố trong khu vực này.")}</p>
          </div>
        </div>}
        {!result.items.length && area !== "online" && <div className={styles.actions}>
          {/^(11|12|14|15)$/.test(area) && <button type="button" className="secondary" onClick={() => choose("northwest")}>{t("Mở rộng sang Tây Bắc")}</button>}
          <button type="button" className="secondary" onClick={() => choose("online")}>{t("Xem sự kiện trực tuyến")}</button>
        </div>}
        {(page > 1 || result.hasMore) && <nav className={styles.actions} aria-label={t("Trang chiến dịch trong khu vực")}>
          <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
          <button type="button" className="secondary" disabled={!result.hasMore} onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
        </nav>}
      </>}
    </div>
  </section>;
}
