import { NextResponse } from "next/server";

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Cross-site requests are not supported." }, { status: 403 });
  }
  const payload = await request.json().catch(() => null);
  const text: unknown = payload?.text;
  const locale = payload?.locale ?? "en";
  if (typeof text !== "string" || !text.trim() || text.length > 3000 || (locale !== "en" && locale !== "vi")) {
    return NextResponse.json({ error: "Invalid post." }, { status: 400 });
  }

  const url = process.env.FEED_TRANSLATOR_URL;
  if (url) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, locale }),
        cache: "no-store",
        signal: AbortSignal.timeout(18000),
      });
      if (response.ok) {
        const result = await response.json();
        if (typeof result.text === "string" && result.text.trim()) {
          return NextResponse.json({ text: result.text });
        }
      }
    } catch {
      // The original post remains available while the translation service recovers.
    }
  }
  return NextResponse.json({ error: "Feed translation is unavailable." }, { status: 503 });
}
