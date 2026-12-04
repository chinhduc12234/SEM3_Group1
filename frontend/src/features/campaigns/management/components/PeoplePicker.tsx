"use client";

import { useState } from "react";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "./PeoplePicker.module.css";

type Option = { id: string; name: string };

export default function PeoplePicker({ label, options, values, change }: {
  label: string; options: Option[]; values: string[]; change: (ids: string[]) => void;
}) {
  const { t } = useLocale();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const available = options.filter((option) => !values.includes(option.id) && option.name.toLocaleLowerCase().includes(query));

  return <fieldset className={styles.picker}>
    <legend>{t(label)} ({values.length})</legend>
    {options.length > 8 && <label>{t("Tìm theo tên")}<input type="search" value={search}
      onChange={(event) => setSearch(event.target.value)} /></label>}
    <label>{t("Thêm người")}<select value="" disabled={!available.length} onChange={(event) => {
      if (!available.some((option) => option.id === event.target.value)) return;
      change([...values, event.target.value]); setSearch("");
    }}>
      <option value="">{t(available.length ? "Chọn thành viên" : "Chưa có lựa chọn.")}</option>
      {available.map((option) => <option key={option.id} value={option.id} translate="no">{option.name}</option>)}
    </select></label>
    {!!values.length && <ul className={styles.selected}>{values.map((id) => {
      const name = options.find((option) => option.id === id)?.name ?? t("Nhân sự không còn hoạt động");
      return <li key={id}><span translate={options.some((option) => option.id === id) ? "no" : undefined}>{name}</span><button type="button" className="quiet" aria-label={`${t("Bỏ chọn")} ${name}`}
        onClick={() => change(values.filter((value) => value !== id))}>×</button></li>;
    })}</ul>}
  </fieldset>;
}
