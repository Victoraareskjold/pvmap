/**
 * Address lookup against Geonorge, run server side.
 *
 * Doing it from the browser would leave us at the mercy of Geonorge's CORS
 * headers, with no error to show for it when they are missing — just empty
 * results. Here we can see what actually happened.
 *
 * Shape: { addresses: [{ id, text, lat, lng }] }
 */

const HEADERS = {
  Accept: "application/json",
  // Geonorge asks clients to identify themselves; anonymous runtimes can be throttled.
  "User-Agent": "pvmap/1.0 (+https://pvmap.vercel.app)",
};

// One retry on 502/503/504 or a network error: Geonorge's outages are often a few seconds long.
async function fetchWithRetry(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (attempt === 0 && [502, 503, 504].includes(res.status)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt > 0) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || searchParams.get("query") || "").trim();

  if (query.length < 3) return Response.json({ addresses: [] });

  const url =
    `https://ws.geonorge.no/adresser/v1/sok` +
    `?sok=${encodeURIComponent(query)}` +
    `&fuzzy=true&treffPerSide=8&utkoordsys=4326`;

  try {
    const res = await fetchWithRetry(url);
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        `[search] Geonorge ${res.status} for "${query}"`,
        res.headers.get("server") ?? "",
        body.slice(0, 300)
      );
      return Response.json(
        { error: `Geonorge svarte ${res.status}`, addresses: [] },
        { status: 502 }
      );
    }

    const data = await res.json();
    const addresses = (data.adresser ?? [])
      .filter((a) => a.representasjonspunkt)
      .map((a) => ({
        id: a.adresseId ?? `${a.kommunenummer}-${a.gardsnummer}-${a.bruksnummer}`,
        text: [a.adressetekst, a.postnummer, a.poststed].filter(Boolean).join(", "),
        lat: a.representasjonspunkt.lat,
        lng: a.representasjonspunkt.lon,
      }));

    return Response.json({ addresses });
  } catch (err) {
    console.error(`[search] Geonorge fetch failed for "${query}":`, err);
    return Response.json(
      { error: "Fikk ikke kontakt med Geonorge", addresses: [] },
      { status: 502 }
    );
  }
}
