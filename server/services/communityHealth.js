const CDC_PLACES_BASE = 'https://chronicdata.cdc.gov/resource/swc5-untb.json';
const OPEN_METEO_AQ_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const OPENFDA_FOOD_RECALLS_BASE = 'https://api.fda.gov/food/enforcement.json';

async function fetchJsonWithTimeout(url, fetchImpl = fetch, timeoutMs = 6000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(url, { signal: controller.signal });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchCountyPlacesMetrics(fips, fetchImpl = fetch) {
    if (!fips || !/^\d{5}$/.test(fips)) return null;
    const url = `${CDC_PLACES_BASE}?locationid=${encodeURIComponent(fips)}&datavaluetypeid=CrdPrv&$limit=12`;
    const rows = await fetchJsonWithTimeout(url, fetchImpl);
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const first = rows[0];
    return {
        county: first.locationname,
        state: first.stateabbr,
        fips: first.locationid,
        year: first.year,
        population: first.totalpopulation ? Number(first.totalpopulation) : null,
        measures: rows.map((r) => ({
            id: r.measureid,
            label: r.short_question_text || r.measure,
            measure: r.measure,
            category: r.category,
            value: r.data_value,
            unit: r.data_value_unit || '%',
        })),
    };
}

export async function fetchAirQuality(latitude, longitude, fetchImpl = fetch) {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const url = `${OPEN_METEO_AQ_BASE}?latitude=${lat}&longitude=${lng}&current=us_aqi,pm2_5,pm10,ozone`;
    const data = await fetchJsonWithTimeout(url, fetchImpl);
    if (!data?.current) return null;

    return {
        us_aqi: data.current.us_aqi,
        pm2_5: data.current.pm2_5,
        pm10: data.current.pm10,
        ozone: data.current.ozone,
        time: data.current.time,
    };
}

export async function fetchStateFdaRecalls(stateCode, fetchImpl = fetch) {
    const state = stateCode?.trim().toUpperCase();
    if (!state || state.length !== 2) return [];

    const url = `${OPENFDA_FOOD_RECALLS_BASE}?search=distribution_pattern:${encodeURIComponent(state)}&sort=report_date:desc&limit=5`;
    const data = await fetchJsonWithTimeout(url, fetchImpl);
    const results = Array.isArray(data?.results) ? data.results : [];

    return results.map((r) => ({
        recall_number: r.recall_number,
        classification: r.classification,
        status: r.status,
        report_date: r.report_date,
        product_description: r.product_description,
        reason_for_recall: r.reason_for_recall,
    }));
}

export async function getCommunityHealthSnapshot({ state, fips, lat, lng }, fetchImpl = fetch) {
    const [placesResult, airResult, recallsResult] = await Promise.allSettled([
        fetchCountyPlacesMetrics(fips, fetchImpl),
        fetchAirQuality(lat, lng, fetchImpl),
        fetchStateFdaRecalls(state, fetchImpl),
    ]);

    return {
        countyHealth: placesResult.status === 'fulfilled' ? placesResult.value : null,
        airQuality: airResult.status === 'fulfilled' ? airResult.value : null,
        fdaRecalls: recallsResult.status === 'fulfilled' ? recallsResult.value : [],
    };
}
