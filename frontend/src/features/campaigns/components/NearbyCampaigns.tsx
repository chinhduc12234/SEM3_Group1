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
import styles from "./NearbyCampaigns.module.css";

const northwest = [11, 12, 14, 15];
const preference = "giveaid:nearby-area";
type Day = { date: string; title: string; location: string; province: string | null; groupIds: string[];
  mapPin: { latitude: number; longitude: number } | null };
type Candidate = { id: string; title: string; campaignType: string; coverMediaId: string | null; days: Day[] };
type Results = { items: Candidate[]; hasMore: boolean };
type Availability = { groups: { groupId: string; canRegister: boolean }[] };

export default function NearbyCampaigns() {
  const { t } = useLocale();
  const provinces = useAddressUnits("/v2/");
  const [area, setArea] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<(Results & { partial: boolean }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [located, setLocated] = useState(false);
  const locationRequest = useRef<AbortController | null>(null);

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

    async function load() {
      const response = await api<Results>(`/api/campaigns/nearby?${options}`, { signal: controller.signal });
      const checked = await Promise.allSettled(response.items.map(async (item) => {
        try {
          const { groups } = await api<Availability>(`/api/volunteers/campaigns/${item.id}/availability`,
            { signal: controller.signal });
          const open = new Set(groups.filter((group) => group.canRegister).map((group) => group.groupId));
          return { ...item, days: item.days.filter((day) => day.groupIds.some((id) => open.has(id))) };
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return { ...item, days: [] };
          throw error;
        }
      }));
      if (controller.signal.aborted) return;
      setResult({ hasMore: response.hasMore, partial: checked.some((item) => item.status === "rejected"),
        items: checked.flatMap((item) => item.status === "fulfilled" && item.value.days.length ? [item.value] : []) });
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [area, page, attempt]);

  const selected = provinces.items.find((item) => String(item.code) === area);
  const areaName = area === "online" ? t("Trực tuyến") : area === "northwest" ? t("Tây Bắc") : selected?.name;
  return <section id="gan-ban" className={styles.section} aria-labelledby="nearby-title">
    <div className={styles.container}>
      <div className={styles.finder} data-locating={locating}>
        <div className={styles.intro}>
          <h2 id="nearby-title">{t("Chiến dịch và sự kiện gần bạn")}</h2>
          <p>{t("Chọn khu vực để tìm chương trình đang tuyển tình nguyện viên.")}</p>
          <div className={styles.radar} aria-hidden="true">
            <span className={styles.sweep} />
            <i /><i /><i />
            <EnvironmentOutlined className={styles.pin} />
          </div>
        </div>
        <div className={styles.controls}>
          <label className={styles.areaLabel}>{t("Khu vực muốn tham gia")}
            <span className={styles.selectWrap}>
              <EnvironmentOutlined aria-hidden="true" />
              <select value={area} onChange={(event) => choose(event.target.value)}>
                <option value="">{t("Chọn tỉnh hoặc vùng")}</option>
                <option value="northwest">{t("Tây Bắc")}</option>
                <option value="online">{t("Sự kiện trực tuyến")}</option>
                {area && !selected && /^[1-9]\d?$/.test(area) && <option value={area}>{t("Tỉnh đã chọn")}</option>}
                <optgroup label={t("Tỉnh, thành phố")}>
                  {provinces.items.map((province) => <option value={province.code} key={province.code}>{province.name}</option>)}
                </optgroup>
              </select>
            </span>
          </label>
          <button type="button" className={styles.locate} onClick={usePosition}
            disabled={locating || !provinces.items.length} aria-busy={locating} aria-describedby="nearby-location-privacy">
            {locating ? <LoadingOutlined /> : <CompassOutlined />}
            {t(locating ? "Đang xác định tỉnh…" : "Dùng vị trí hiện tại")}
          </button>
          <small id="nearby-location-privacy" className={styles.privacy}>
            <SafetyOutlined aria-hidden="true" />
            {t("Gửi vị trí đã làm tròn cho Photon để xác định tỉnh. Give-AID chỉ nhớ tỉnh đã chọn.")}
          </small>
          <div aria-live="polite">
            {locationError && <p className={styles.warning}>{t(locationError)}</p>}
            {located && areaName && <p className={styles.located}><EnvironmentOutlined /> <bdi>{areaName}</bdi></p>}
          </div>
          {provinces.error && <p className={styles.warning} role="status">{t("Chưa tải được danh sách tỉnh, thành phố.")}{" "}
            <button type="button" className="secondary" onClick={provinces.retry}>{t("Tải lại")}</button></p>}
        </div>
      </div>
      {area && !result && !failed && <div className={styles.notice} role="status">
        <LoadingOutlined /> {t("Đang tìm chương trình phù hợp…")}
      </div>}
      {failed && <div className={styles.notice} role="alert">{t("Chưa tải được chương trình gần bạn.")}{" "}
        <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>{t("Tải lại")}</button></div>}
      {result && <>
        {result.partial && <p className={styles.notice} role="status">{t("Chưa kiểm tra được suất đăng ký của một số chương trình.")}{" "}
          <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>{t("Tải lại")}</button></p>}
        {result.items.length ? <ul className={styles.cards}>{result.items.map((item) => {
          const day = item.days[0];
          return <li key={item.id}>
            {item.coverMediaId
              ? <img loading="lazy" alt="" src={`/api/campaigns/${item.id}/media/${item.coverMediaId}`} />
              : <span className={styles.cardCover} aria-hidden="true"><EnvironmentOutlined /></span>}
            <div>
              <p className={styles.cardMeta}>{t(campaignTypes[item.campaignType] ?? "Chương trình")} · {formatCampaignDate(day.date)}</p>
              <h3 data-public-translation="">{item.title}</h3>
              <p data-public-translation="">{day.title}</p>
              <p className={styles.cardLocation}>
                {area === "online" ? <GlobalOutlined /> : <EnvironmentOutlined />}
                {area === "online" ? t("Trực tuyến") : day.location || day.province}
              </p>
              <Link href={`/chien-dich/${item.id}#tham-gia`}>{t("Xem lịch và đăng ký")} <ArrowRightOutlined /></Link>
              {day.mapPin && <a href={`https://www.google.com/maps/search/?api=1&query=${day.mapPin.latitude},${day.mapPin.longitude}`}
                target="_blank" rel="noreferrer">{t("Xem bản đồ")}</a>}
            </div>
          </li>;
        })}</ul> : !result.partial && <div className={styles.empty} role="status">
          <span className={styles.emptyIcon} aria-hidden="true"><CompassOutlined /></span>
          <div>{areaName && <strong>{areaName}</strong>}
            <p>{t("Chưa thấy chương trình còn nhận đăng ký trong lượt tìm này.")}</p>
          </div>
        </div>}
        {!result.items.length && area !== "online" && <div className={styles.actions}>
          {/^(11|12|14|15)$/.test(area) && <button type="button" className="secondary" onClick={() => choose("northwest")}>{t("Mở rộng sang Tây Bắc")}</button>}
          <button type="button" className="secondary" onClick={() => choose("online")}>{t("Xem sự kiện trực tuyến")}</button>
        </div>}
        {(page > 1 || result.hasMore) && <nav className={styles.actions} aria-label={t("Trang chương trình gần bạn")}>
          <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
          <button type="button" className="secondary" disabled={!result.hasMore} onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
        </nav>}
      </>}
    </div>
  </section>;
}
