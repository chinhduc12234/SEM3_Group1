"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { causes } from "../types/campaigns";

type Cause = { code: string; name: string; isActive: boolean };

export function useCampaignCauses() {
  const [items, setItems] = useState<Cause[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api<{ items: Cause[] }>("/api/campaigns/catalogs/causes", { signal: request.signal })
      .then(({ items }) => {
        if (!request.signal.aborted) setItems(items);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, [attempt]);

  const label = (code: string) => items?.find((item) => item.code === code)?.name ?? causes[code] ?? code;

  function choices(current: string) {
    const options = (items ?? []).filter((item) => item.isActive || item.code === current);
    if (current && !options.some((item) => item.code === current)) {
      options.unshift({ code: current, name: label(current), isActive: false });
    }
    return options;
  }

  return {
    items: items ?? [], label, choices, failed,
    loading: !items && !failed,
    retry: () => {
      setFailed(false);
      setAttempt((current) => current + 1);
    },
  };
}
