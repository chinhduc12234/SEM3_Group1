"use client";

import Link from "next/link";
import { ArrowRightOutlined, CheckOutlined, CloseOutlined, CompassOutlined, EnvironmentOutlined, GlobalOutlined, LoadingOutlined, SafetyOutlined, SearchOutlined } from "@ant-design/icons";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { formatCampaignDate } from "../formatCampaignDate";
import { campaignTypes, type AddressUnit } from "../types/campaigns";
import { addressDisplayName } from "../addressDisplayName";
import styles from "./NearbyCampaigns.module.css";

const northwest = [11, 12, 14, 15];
const preference = "giveaid:nearby-area";
const fallbackCover = "/images/organization-outreach.png";
const gpsRadius = 50;
type Pin = { latitude: number; longitude: number };
type Day = { date: string | null; title: string; location: string; province: string | null;
  groupIds: string[]; mapPin: Pin | null; distanceKm: number | null };
type Campaign = { id: string; title: string; campaignType: string; coverMediaId: string | null;
  location: string; startDate: string | null; days: Day[]; distanceKm: number | null };
type Results = { items: Campaign[]; hasMore: boolean };
type Availability = { groups: { groupId: string; canRegister: boolean }[] };

function searchKey(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "");
}

export default function NearbyCampaigns() {
  const { t, locale } = useLocale();
  const [provinces, setProvinces] = useState<AddressUnit[]>([]);
  const [provinceError, setProvinceError] = useState(false);
  const [provinceAttempt, setProvinceAttempt] = useState(0);
  const [area, setArea] = useState("");
  const [position, setPosition] = useState<(Pin & { accuracy: number }) | null>(null);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Results | null>(null);
  const [availability, setAvailability] = useState<Record<string, boolean | null>>({});
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});
  const locationRequest = useRef<AbortController | null>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const pickerDialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const selected = provinces.find((item) => String(item.code) === area);
  const areaName = area === "online" ? t("Trực tuyến") : area === "northwest" ? t("Tây Bắc")
    : selected && addressDisplayName(selected.name, locale);
  const searching = !!position || area === "online" || area === "northwest" || /^[1-9]\d?$/.test(area);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  useEffect(() => {
    try { setArea(localStorage.getItem(preference) ?? ""); } catch { /* Storage is optional. */ }
    return () => locationRequest.current?.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api<AddressUnit[]>("/api/campaigns/nearby/areas", { signal: controller.signal }).then((items) => {
      if (!controller.signal.aborted) { setProvinces(items); setProvinceError(false); }
    }).catch(() => { if (!controller.signal.aborted) setProvinceError(true); });
    return () => controller.abort();
  }, [provinceAttempt]);

  function resetResults() {
    setPage(1);
    setResult(null);
    setFailed(false);
    setAvailability({});
  }

  useEffect(() => {
    const dialog = pickerDialog.current;
    if (!pickerOpen || !dialog || dialog.open) return;
    dialog.showModal();
    searchInput.current?.focus();
  }, [pickerOpen]);

  function openPicker() {
    setQuery("");
    setPickerOpen(true);
  }

  function closePicker() {
    pickerDialog.current?.close();
    setPickerOpen(false);
    pickerButton.current?.focus();
  }

  function choose(value: string) {
    locationRequest.current?.abort();
    setLocating(false);
    setLocationError("");
    setPosition(null);
    if (value !== area || position) resetResults();
    setArea(value);
    closePicker();
    try { localStorage.setItem(preference, value); } catch { /* Storage is optional. */ }
  }

  function usePosition() {
    setLocationError("");
    setPickerOpen(false);
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocationError("GPS cần HTTPS hoặc localhost. Bạn có thể chọn tỉnh, thành phố.");
      return;
    }
    const request = new AbortController();
    locationRequest.current?.abort();
    locationRequest.current = request;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (request.signal.aborted) return;
      setLocating(false);
      if (!Number.isFinite(coords.accuracy) || coords.accuracy > 5000) {
        setLocationError("Vị trí hiện tại quá thiếu chính xác. Hãy bật định vị chính xác hoặc chọn khu vực.");
        return;
      }
      resetResults();
      setPosition({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy });
    }, (error) => {
      if (request.signal.aborted) return;
      setLocating(false);
      setLocationError(error.code === 1 ? "Bạn chưa cấp quyền vị trí. Hãy chọn tỉnh hoặc vùng."
        : error.code === 3 ? "Định vị quá thời gian. Hãy thử lại hoặc chọn khu vực."
        : "Chưa lấy được vị trí của bạn. Hãy chọn tỉnh hoặc vùng.");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
    const options = new URLSearchParams({ page: String(page) });
    if (area === "online") options.set("online", "true");
    else for (const code of area === "northwest" ? northwest : [Number(area)]) options.append("province", String(code));

    async function load() {
      const response = position
        ? await api<Results>("/api/campaigns/nearby/gps", { method: "POST", signal,
          body: JSON.stringify({ latitude: position.latitude, longitude: position.longitude, page }) })
        : await api<Results>(`/api/campaigns/nearby?${options}`, { signal });
      if (controller.signal.aborted) return;
      setResult(response);
      const availabilitySignal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
      await Promise.all(response.items.map(async (item) => {
        const groupIds = new Set(item.days.flatMap((day) => day.groupIds));
        if (!groupIds.size) return;
        let open: boolean | null = null;
        try {
          const { groups } = await api<Availability>(`/api/volunteers/campaigns/${item.id}/availability`, { signal: availabilitySignal });
          open = groups.some((group) => groupIds.has(group.groupId) && group.canRegister);
        } catch { /* Campaign results remain available if registration status cannot be loaded. */ }
        if (!controller.signal.aborted) setAvailability((current) => ({ ...current, [item.id]: open }));
      }));
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [area, position, page, attempt, searching]);

  function changePage(next: number) {
    setResult(null);
    setAvailability({});
    setFailed(false);
    setPage(next);
    document.getElementById("nearby-results")?.scrollIntoView({ block: "start" });
  }

  const matching = provinces.filter((province) => [province.name, addressDisplayName(province.name, locale)]
    .some((name) => searchKey(name).includes(searchKey(query))));
  function submitArea(event: FormEvent) {
    event.preventDefault();
    if (query.trim() && matching.length === 1) choose(String(matching[0].code));
  }

  const scope = position ? t("Trong bán kính {0} km").replace("{0}", String(gpsRadius)) : areaName;
  return <section id="gan-ban" className={styles.section} aria-labelledby="nearby-title">
    <div className={styles.container}>
      <div className={styles.finder}>
        <div className={styles.intro}>
          <div className={styles.introIcon} aria-hidden="true"><EnvironmentOutlined /></div>
          <div>
            <h2 id="nearby-title">{t("Chiến dịch gần bạn")}</h2>
            <p>{t("Tìm theo tỉnh, thành phố hoặc xem các địa điểm chiến dịch trong vòng 50 km quanh bạn.")}</p>
          </div>
        </div>
        <div className={styles.controls}>
          <div className={styles.areaField}>
            <span className={styles.areaLabel} id="nearby-area-label">{t("Tìm theo khu vực")}</span>
            <button ref={pickerButton} id="nearby-area" type="button" className={styles.areaButton}
              aria-labelledby="nearby-area-label nearby-area-value" aria-haspopup="dialog" aria-expanded={pickerOpen}
              aria-controls="nearby-area-picker" onClick={openPicker}>
              <EnvironmentOutlined /><span id="nearby-area-value">{(!position && areaName) || t("Chọn tỉnh hoặc vùng")}</span>
              <span aria-hidden="true" className={styles.chevron} />
            </button>
          </div>
          <div className={styles.gpsField}>
            <span className={styles.areaLabel}>{t("Tìm quanh tôi")}</span>
            <button type="button" className={styles.locate} onClick={usePosition} disabled={locating}
              aria-busy={locating} aria-describedby="nearby-location-privacy">
              {locating ? <LoadingOutlined /> : <CompassOutlined />}
              {t(locating ? "Đang lấy vị trí…" : position ? "Cập nhật vị trí" : "Vị trí của tôi")}
              {!locating && <span className={styles.radius}>50 km</span>}
            </button>
          </div>
          <small id="nearby-location-privacy" className={styles.privacy}><SafetyOutlined />
            {t("Tọa độ của bạn chỉ dùng để tính khoảng cách.")}</small>
          <div className={styles.locationFeedback} aria-live="polite">
            {locationError && <p className={styles.warning}>{t(locationError)}</p>}
            {position && !locationError && <p className={styles.located}><CheckOutlined />
              {t("Độ chính xác GPS khoảng {0} m").replace("{0}", number.format(Math.ceil(position.accuracy)))}</p>}
          </div>
        </div>
      </div>
      {pickerOpen && <dialog id="nearby-area-picker" ref={pickerDialog} className={styles.picker}
        aria-labelledby="nearby-picker-title" onCancel={(event) => { event.preventDefault(); closePicker(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closePicker(); }}>
        <form className={styles.pickerPanel} onSubmit={submitArea}>
          <div className={styles.pickerHeader}>
            <div className={styles.pickerMark} aria-hidden="true"><EnvironmentOutlined /></div>
            <h3 id="nearby-picker-title">{t("Chọn tỉnh hoặc vùng")}</h3>
            <button type="button" className={styles.closePicker} onClick={closePicker} aria-label={t("Đóng")}><CloseOutlined /></button>
          </div>
          <div className={styles.search}>
            <SearchOutlined aria-hidden="true" />
            <input ref={searchInput} type="search" aria-label={t("Tìm tỉnh, thành phố")}
              placeholder={t("Tìm tỉnh, thành phố")} value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          {!query && <div className={styles.quickAreas}>
            <button type="button" aria-pressed={!position && area === "northwest"} onClick={() => choose("northwest")}><CompassOutlined /> {t("Tây Bắc")}</button>
            <button type="button" aria-pressed={!position && area === "online"} onClick={() => choose("online")}><GlobalOutlined /> {t("Trực tuyến")}</button>
          </div>}
          {provinceError ? <p className={styles.pickerNote}>{t("Chưa tải được danh sách tỉnh, thành phố.")}{" "}
            <button type="button" className="secondary" onClick={() => setProvinceAttempt((value) => value + 1)}>{t("Tải lại")}</button></p>
            : !provinces.length ? <p className={styles.pickerNote} role="status"><LoadingOutlined /> {t("Đang tải khu vực…")}</p>
            : matching.length ? <ul className={styles.areaList}>{matching.map((province) => {
                const active = !position && area === String(province.code);
                return <li key={province.code}><button type="button" aria-pressed={active} onClick={() => choose(String(province.code))}>
                  <span translate="no">{addressDisplayName(province.name, locale)}</span>{active && <CheckOutlined />}
                </button></li>;
              })}</ul> : <p className={styles.pickerNote} role="status">{t("Không tìm thấy tỉnh, thành phố phù hợp.")}</p>}
        </form>
      </dialog>}
      <div id="nearby-results" className={styles.results} aria-busy={searching && !result && !failed}>
        {searching && !result && !failed && <div className={styles.notice} role="status">
          <LoadingOutlined /> {t("Đang tìm chiến dịch trong khu vực…")}</div>}
        {failed && <div className={styles.notice} role="alert">{t("Chưa tải được chiến dịch trong khu vực.")}
          <button type="button" className="secondary" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>{t("Tải lại")}</button></div>}
        {result && <>
          <div className={styles.resultsHeading} aria-live="polite">
            <div><h3>{scope || t("Chiến dịch đã công bố")}</h3>
              {position && <p>{t("Sắp xếp theo khoảng cách đường chim bay. Chỉ tính địa điểm đã có ghim.")}</p>}</div>
            <span className={styles.count}>{t("{0} chiến dịch").replace("{0}", number.format(result.items.length) + (result.hasMore ? "+" : ""))}</span>
          </div>
          {result.items.length ? <ul className={styles.cards}>{result.items.map((item) => {
            const day = item.days[0];
            const open = availability[item.id];
            const date = day.date ?? item.startDate;
            return <li key={item.id}>
              <div className={styles.coverWrap}>
                <img loading="lazy" alt={t("Ảnh đại diện chiến dịch {0}").replace("{0}", item.title)}
                  src={item.coverMediaId && !failedCovers[item.id]
                    ? `/api/campaigns/${item.id}/media/${item.coverMediaId}` : fallbackCover}
                  onError={() => setFailedCovers((current) => ({ ...current, [item.id]: true }))} />
                {item.distanceKm != null && <span className={styles.distance}><CompassOutlined /> {number.format(item.distanceKm)} km</span>}
              </div>
              <div className={styles.cardContent}>
                <p className={styles.cardMeta}>{t(campaignTypes[item.campaignType] ?? "Chương trình")}
                  {typeof open === "boolean" && <span className={open ? styles.openStatus : styles.closedStatus}>
                    {t(open ? "Đang mở đăng ký" : "Đã đóng đăng ký")}</span>}
                </p>
                <h4 data-public-translation="">{item.title}</h4>
                <p className={styles.cardLocation}>{area === "online" && !position ? <GlobalOutlined /> : <EnvironmentOutlined />}
                  {area === "online" && !position ? t("Trực tuyến") : day.location || day.province || item.location}</p>
                {date && <p className={styles.dateLine}>{formatCampaignDate(date)}</p>}
                {item.days.length > 1 && <details className={styles.extraDays}>
                  <summary>{t("Xem thêm địa điểm và lịch")}</summary>
                  <ul>{item.days.slice(1).map((point, index) => <li key={index}>
                    {point.date && formatCampaignDate(point.date)} {point.location || point.province || t("Trực tuyến")}
                    {point.distanceKm != null && <> · {number.format(point.distanceKm)} km</>}
                  </li>)}</ul>
                </details>}
                <div className={styles.cardActions}>
                  <Link className={styles.detailsLink} href={`/chien-dich/${item.id}`}>{t("Xem chi tiết")} <ArrowRightOutlined /></Link>
                  {day.mapPin && <a href={`https://www.google.com/maps/search/?api=1&query=${day.mapPin.latitude},${day.mapPin.longitude}`}
                    target="_blank" rel="noreferrer">{t("Xem bản đồ")}</a>}
                </div>
              </div>
            </li>;
          })}</ul> : <div className={styles.empty} role="status">
            <span className={styles.emptyIcon} aria-hidden="true"><CompassOutlined /></span>
            <div><strong>{t(position ? "Chưa có địa điểm đã ghim trong vòng 50 km." : "Chưa có chiến dịch đã công bố trong khu vực này.")}</strong>
              {position && <p>{t("Chọn tỉnh hoặc vùng để xem cả chiến dịch chưa có ghim.")}</p>}</div>
            {position && <button type="button" className="secondary" onClick={openPicker}>{t("Chọn tỉnh hoặc vùng")}</button>}
          </div>}
          {(page > 1 || result.hasMore) && <nav className={styles.actions} aria-label={t("Trang chiến dịch trong khu vực")}>
            <button type="button" className="secondary" disabled={page === 1} onClick={() => changePage(page - 1)}>{t("Trang trước")}</button>
            <span>{t("Trang {0}").replace("{0}", number.format(page))}</span>
            <button type="button" className="secondary" disabled={!result.hasMore} onClick={() => changePage(page + 1)}>{t("Trang sau")}</button>
          </nav>}
        </>}
      </div>
    </div>
  </section>;
}