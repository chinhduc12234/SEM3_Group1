import { useEffect, useState } from "react";
import type { AddressUnit } from "../types/campaigns";

const apiRoot = "https://provinces.open-api.vn/api";
const cachedUnits = new Map<string, AddressUnit[]>();

export function useAddressUnits(path: string | null, collection?: "districts" | "wards") {
  const [result, setResult] = useState<{ path: string; items: AddressUnit[]; error: boolean }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!path || cachedUnits.has(path)) return;
    const controller = new AbortController();
    fetch(apiRoot + path, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        const units = collection ? data[collection] : data;
        if (!Array.isArray(units)) throw new Error();
        const items = units.map(({ code, name }) => ({ code, name })) as AddressUnit[];
        cachedUnits.set(path, items);
        if (!controller.signal.aborted) setResult({ path, items, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ path, items: [], error: true });
      });
    return () => controller.abort();
  }, [attempt, collection, path]);
  const items = path ? cachedUnits.get(path) : undefined;
  return {
    items: items ?? [],
    error: !items && result?.path === path && result.error,
    loading: !!path && !items && result?.path !== path,
    retry: () => {
      setResult(undefined);
      retry((current) => current + 1);
    },
  };
}
