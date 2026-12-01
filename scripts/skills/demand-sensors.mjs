/**
 * scripts/skills/demand-sensors.mjs
 * Capa 4 — Sensores Exógenos Privacy-First (Zero-PII).
 * 1. Lee eventos reales agregados de producto desde GA4 Data API
 *    (emo_insight_feedback, maturity_diagnosis, roi_calculation, recipe_copy, emo_comment_submit).
 * 2. Consulta Google Search Console API (si hay permiso webmasters.readonly)
 *    para detectar consultas reales de pymes con impresiones y bajo CTR.
 */

const TRACKED_EVENTS = [
  "emo_insight_feedback",
  "emo_comment_submit",
  "maturity_diagnosis",
  "roi_calculation",
  "recipe_copy",
];

export async function fetchGa4ProductEvents(propertyId, accessToken, fetchImpl = fetch) {
  if (!propertyId || !accessToken) return null;

  try {
    const res = await fetchImpl(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ startDate: "7daysAgo", endDate: "today" }],
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }],
        }),
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const counts = {
      emo_insight_feedback: 0,
      emo_comment_submit: 0,
      maturity_diagnosis: 0,
      roi_calculation: 0,
      recipe_copy: 0,
    };
    for (const row of data.rows || []) {
      const name = String(row?.dimensionValues?.[0]?.value || "");
      const count = parseInt(row?.metricValues?.[0]?.value || "0", 10) || 0;
      if (TRACKED_EVENTS.includes(name)) {
        counts[name] = count;
      }
    }
    return counts;
  } catch {
    return null;
  }
}

function buildGscCandidates(siteUrl, noFallback = false) {
  const candidates = [siteUrl];
  if (!noFallback) {
    if (/^https?:\/\/([^/]+)\/?$/i.test(siteUrl)) {
      const host = siteUrl.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
      candidates.push(`sc-domain:${host}`);
    } else if (/^sc-domain:(.+)$/i.test(siteUrl)) {
      const host = siteUrl.replace(/^sc-domain:/i, "").trim();
      candidates.push(`https://${host}/`);
    }
  }
  return [...new Set(candidates)];
}

function getGscDateWindow(options = {}) {
  const endDate = options.endDate || new Date().toISOString().slice(0, 10);
  const startDateObj = new Date(`${endDate}T12:00:00Z`);
  startDateObj.setUTCDate(startDateObj.getUTCDate() - 28);
  const startDate = options.startDate || startDateObj.toISOString().slice(0, 10);
  return { startDate, endDate };
}

export async function fetchGscDemandQueries(
  siteUrl = "https://aievolutio.com/",
  accessToken = "",
  fetchImpl = fetch,
  options = {},
) {
  if (!siteUrl || !accessToken) return null;

  const { startDate, endDate } = getGscDateWindow(options);

  try {
    const candidates = buildGscCandidates(siteUrl, Boolean(options.noFallback));
    let anySuccess = false;

    for (const candidateUrl of candidates) {
      const encodedSite = encodeURIComponent(candidateUrl);
      const res = await fetchImpl(
        `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            startDate,
            endDate,
            dimensions: ["query"],
            rowLimit: 15,
          }),
        },
      );
      if (!res.ok) {
        console.warn(`[GSC API] HTTP ${res.status} al consultar "${candidateUrl}".`);
        continue;
      }
      anySuccess = true;
      const data = await res.json();
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const parsed = rows
        .map((r) => ({
          query: String(r?.keys?.[0] || "").trim(),
          clicks: Number(r?.clicks || 0),
          impressions: Number(r?.impressions || 0),
          ctr: Math.round(Number(r?.ctr || 0) * 1000) / 10,
          position: Math.round(Number(r?.position || 0) * 10) / 10,
        }))
        .filter((q) => q.query && q.impressions >= 1)
        .sort((a, b) => b.impressions - a.impressions);

      // Si esta propiedad ya devuelve consultas reales, usarlas; si devuelve 0, probar el resto (p. ej. sc-domain:)
      if (parsed.length > 0) {
        return parsed;
      }
    }
    return anySuccess ? [] : null;
  } catch (err) {
    console.warn(`[GSC API] Error consultando Search Console: ${err.message}`);
    return null;
  }
}

export async function fetchGscSiteSummary(
  siteUrl = "https://aievolutio.com/",
  accessToken = "",
  fetchImpl = fetch,
  options = {},
) {
  if (!siteUrl || !accessToken) return null;

  const { startDate, endDate } = getGscDateWindow(options);

  try {
    const candidates = buildGscCandidates(siteUrl, Boolean(options.noFallback));
    let fallbackEmpty = null;

    for (const candidateUrl of candidates) {
      const encodedSite = encodeURIComponent(candidateUrl);
      const res = await fetchImpl(
        `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            startDate,
            endDate,
            dimensions: ["page"],
            rowLimit: 10,
          }),
        },
      );
      if (!res.ok) {
        continue;
      }
      const data = await res.json();
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const topPages = rows
        .map((r) => ({
          page: String(r?.keys?.[0] || "").trim(),
          clicks: Number(r?.clicks || 0),
          impressions: Number(r?.impressions || 0),
          ctr: Math.round(Number(r?.ctr || 0) * 1000) / 10,
          position: Math.round(Number(r?.position || 0) * 10) / 10,
        }))
        .filter((p) => p.page && p.impressions >= 1)
        .sort((a, b) => b.impressions - a.impressions);

      const totalClicks = topPages.reduce((acc, p) => acc + p.clicks, 0);
      const totalImpressions = topPages.reduce((acc, p) => acc + p.impressions, 0);
      const summary = {
        propertyUrl: candidateUrl,
        totalClicks,
        totalImpressions,
        topPages: topPages.slice(0, 5),
      };

      if (totalImpressions > 0) {
        return summary;
      }
      if (!fallbackEmpty) {
        fallbackEmpty = summary;
      }
    }
    return fallbackEmpty;
  } catch (err) {
    console.warn(`[GSC API] Error consultando resumen de páginas: ${err.message}`);
    return null;
  }
}
