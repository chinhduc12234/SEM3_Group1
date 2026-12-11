import type { AddressUnit } from "./types/campaigns";

const provinceAliases: Record<string, string> = {
  hanoi: "ha noi",
  hochiminh: "ho chi minh",
  "ho chi minh city": "ho chi minh",
  danang: "da nang",
  haiphong: "hai phong",
  cantho: "can tho",
  "thua thien hue": "hue",
  "ha giang": "tuyen quang",
  "yen bai": "lao cai",
  "bac kan": "thai nguyen",
  "bac giang": "bac ninh",
  "vinh phuc": "phu tho",
  "hoa binh": "phu tho",
  "hai duong": "hai phong",
  "thai binh": "hung yen",
  "ha nam": "ninh binh",
  "nam dinh": "ninh binh",
  "quang binh": "quang tri",
  "quang nam": "da nang",
  "kon tum": "quang ngai",
  "binh dinh": "gia lai",
  "ninh thuan": "khanh hoa",
  "phu yen": "dak lak",
  "dak nong": "lam dong",
  "binh thuan": "lam dong",
  "binh phuoc": "dong nai",
  "binh duong": "ho chi minh",
  "ba ria vung tau": "ho chi minh",
  "long an": "tay ninh",
  "tien giang": "dong thap",
  "ben tre": "vinh long",
  "tra vinh": "vinh long",
  "kien giang": "an giang",
  "soc trang": "can tho",
  "hau giang": "can tho",
  "bac lieu": "ca mau",
};

function provinceName(name: string) {
  const normalized = name.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/-/g, " ").replace(/\s+/g, " ")
    .replace(/^(tinh|thanh pho|tp\.?|province|city)\s+|\s+(province|city)$/g, "").trim();
  return provinceAliases[normalized] ?? normalized;
}

export function findProvinceByName(provinces: AddressUnit[], name: string): AddressUnit | undefined {
  const normalized = provinceName(name);
  return provinces.find((province) => provinceName(province.name) === normalized);
}

export async function provinceFromPosition(provinces: AddressUnit[], location: Pick<Geolocation, "getCurrentPosition">,
  signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<AddressUnit | undefined> {
  const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
    location.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: 60000 }));
  signal.throwIfAborted();
  const response = await fetcher("/geocode-location/reverse", {
    method: "POST", signal, cache: "no-store", credentials: "omit",
    headers: { "Content-Type": "application/json", "X-Requested-With": "GiveAid" },
    body: JSON.stringify({ latitude: Number(coords.latitude.toFixed(2)), longitude: Number(coords.longitude.toFixed(2)) }),
  });
  if (!response.ok) throw new Error();
  const { province }: { province: string | null } = await response.json();
  signal.throwIfAborted();
  return province ? findProvinceByName(provinces, province) : undefined;
}
