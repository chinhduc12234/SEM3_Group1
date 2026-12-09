"use client";
import heroStyles from "@/features/public-site/home/HeroSlideshow.module.css";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/shared/i18n/LocaleProvider";

import homeContent from "../../../../public/giveaid-home.json";

const { slides } = homeContent;

export default function HeroSlideshow() {
  const { t } = useLocale();
  const [index, setIndex] = useState(0);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) setIndex((current) => (current + 1) % slides.length);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [index, reduced]);

  const go = (next: number) => setIndex((next + slides.length) % slides.length);
  const slide = slides[index];

  return (
    <section
      className={heroStyles.slider}
      aria-label={t("Những khoảnh khắc sẻ chia")}
      aria-roledescription={t("trình chiếu")}
    >
      <div className={heroStyles.sliderLayout}>
        <div className={heroStyles.sliderCopy}>
          <p className="ga-overline">
            <span /> {t("CÙNG NHAU TẠO NÊN THAY ĐỔI")}
          </p>
          <div key={index} className={heroStyles.sliderMessage} aria-live="off">
            <h1>
              {t(slide.title)}
              <br />
              <em>{t(slide.accent)}</em>
            </h1>
          </div>
          <p>
            {t(
              "Kết nối những tấm lòng với những câu chuyện cần được sẻ chia. Cùng Give-AID góp sức cho một cộng đồng tốt đẹp hơn.",
            )}
          </p>
          <div className={heroStyles.heroActions}>
            <Link className="ga-button" href="/chien-dich">
              {t("Khám phá chiến dịch")} <span>↗</span>
            </Link>
            <Link className={heroStyles.heroLink} href="/cach-tham-gia">
              {t("Cách tham gia")} ↓
            </Link>
          </div>
        </div>
        <div className={heroStyles.sliderVisual}>
          {slides.map((item, i) => (
            <img
              key={item.src}
              className={`${heroStyles.sliderPhoto}${i === index ? ` ${heroStyles.isActive}` : ""}`}
              src={item.src}
              alt={i === index ? t(item.alt) : ""}
              aria-hidden={i !== index}
              fetchPriority={i === 0 ? "high" : "auto"}
            />
          ))}
          <div className={heroStyles.sliderCaption}>
            <span>{t(slide.label)}</span>
            <span>{String(index + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}</span>
          </div>
        </div>
      </div>
      <div className={heroStyles.sliderDots} aria-label={t("Chọn trang trình chiếu")}>
        {slides.map((item, i) => (
          <button
            key={item.src}
            type="button"
            aria-label={t(`Xem ảnh ${i + 1}: ${item.label}`)}
            aria-pressed={i === index}
            className={i === index ? heroStyles.isActive : ""}
            onClick={() => go(i)}
          >
            <span />
          </button>
        ))}
      </div>
    </section>
  );
}
