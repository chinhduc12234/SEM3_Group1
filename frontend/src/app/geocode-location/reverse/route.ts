import { NextRequest, NextResponse } from "next/server";

function provinceResponse(province: string | null, status = 200) {
  return NextResponse.json({ province }, { status, headers: { "Cache-Control": "no-store" } });
}

type PhotonProperties = { countrycode?: string; state?: string; city?: string };

function cleanPlace(value?: string) {
  const trimmed = value?.trim();
  return trimmed && !/^(việt nam|viet nam|vietnam)$/i.test(trimmed) ? trimmed : undefined;
}

export async function POST(request: NextRequest) {
  if (request.headers.get("X-Requested-With") !== "GiveAid" || request.headers.get("Sec-Fetch-Site") === "cross-site")
    return provinceResponse(null, 403);

  const point: { latitude?: unknown; longitude?: unknown } | null = await request.json().catch(() => null);
  const { latitude, longitude } = point ?? {};
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180)
    return provinceResponse(null, 400);

  const url = new URL("https://photon.komoot.io/reverse");
  url.searchParams.set("lat", latitude.toFixed(2));
  url.searchParams.set("lon", longitude.toFixed(2));
  url.searchParams.set("limit", "3");
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.any([request.signal, AbortSignal.timeout(7000)]) });
    if (!response.ok) return provinceResponse(null, 502);
    const result: { features?: { properties?: PhotonProperties }[] } = await response.json();
    const vn = result.features?.map((feature) => feature.properties).filter((property): property is PhotonProperties => property?.countrycode === "VN") ?? [];
    // Photon puts centrally-governed cities (Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ, Huế) in `city` with empty/country `state`.
    const province = vn.map((property) => cleanPlace(property.state)).find(Boolean)
      ?? vn.map((property) => cleanPlace(property.city)).find(Boolean);
    return provinceResponse(province ?? null);
  } catch {
    return provinceResponse(null, 502);
  }
}
