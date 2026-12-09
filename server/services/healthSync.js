const CDC_ARI_URL = 'https://data.cdc.gov/resource/f3zz-zga5.json?$order=week_end%20DESC&$limit=120';
const WHO_INDICATORS_URL =
    "https://ghoapi.azureedge.net/api/Indicator?$filter=contains(IndicatorName,'Influenza')%20or%20contains(IndicatorName,'Cholera')&$top=10";

function mapCdcLabelToSeverity(label = '') {
    const normalized = label.trim().toLowerCase();
    if (normalized === 'very high' || normalized === 'critical') return 'Critical';
    if (normalized === 'high') return 'High';
    if (normalized === 'moderate') return 'Moderate';
    return 'Low';
}

async function getStateCenters(db) {
    const res = await db.query(
        `SELECT state_code, state_name,
                AVG(latitude) AS latitude,
                AVG(longitude) AS longitude
         FROM us_locations
         GROUP BY state_code, state_name`
    );
    const byName = new Map();
    for (const row of res.rows) {
        byName.set(row.state_name.toLowerCase(), {
            state_code: row.state_code,
            latitude: Number(row.latitude),
            longitude: Number(row.longitude),
        });
    }
    return byName;
}

export async function syncCdcAlerts(db, fetchImpl = fetch) {
    const response = await fetchImpl(CDC_ARI_URL);
    if (!response.ok) {
        throw new Error(`CDC API error: ${response.status}`);
    }
    const rows = await response.json();
    const stateCenters = await getStateCenters(db);

    const latestByGeo = new Map();
    for (const row of rows) {
        if (!row?.geography || !row?.week_end) continue;
        if (!latestByGeo.has(row.geography)) {
            latestByGeo.set(row.geography, row);
        }
    }

    let upserted = 0;
    for (const [geography, row] of latestByGeo.entries()) {
        const isNational = geography.toLowerCase() === 'united states';
        const stateInfo = stateCenters.get(geography.toLowerCase());
        if (!isNational && !stateInfo) continue;

        const weekDate = String(row.week_end).slice(0, 10);
        const externalId = `cdc-ari-${geography.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${weekDate}`;
        const severity = mapCdcLabelToSeverity(row.label);
        const pct = row.percent_visits_ari ? `${row.percent_visits_ari}%` : 'N/A';

        await db.query(
            `INSERT INTO official_alerts (
                source, external_id, disease_name, category, severity,
                state_code, county_name, city_name, metric_label, metric_value,
                summary, source_url, latitude, longitude, published_at, fetched_at
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
            ON CONFLICT (source, external_id) DO UPDATE SET
                severity = EXCLUDED.severity,
                metric_value = EXCLUDED.metric_value,
                summary = EXCLUDED.summary,
                fetched_at = NOW()`,
            [
                'CDC',
                externalId,
                'Acute Respiratory Illness (ARI) Activity',
                'Surveillance',
                severity,
                isNational ? null : stateInfo.state_code,
                null,
                isNational ? null : geography,
                'ED Visits for ARI',
                `${pct} (${row.label || 'Unknown'})`,
                `CDC surveillance for ${geography} (week ending ${weekDate}): ${row.label || 'Unknown'} ARI activity (${pct} of ED visits).`,
                'https://data.cdc.gov/resource/f3zz-zga5.json',
                isNational ? 39.8283 : stateInfo.latitude,
                isNational ? -98.5795 : stateInfo.longitude,
                new Date(row.week_end),
            ]
        );
        upserted += 1;
    }

    return upserted;
}

export async function syncWhoAlerts(db, fetchImpl = fetch) {
    const response = await fetchImpl(WHO_INDICATORS_URL);
    if (!response.ok) {
        throw new Error(`WHO API error: ${response.status}`);
    }
    const payload = await response.json();
    const indicators = Array.isArray(payload?.value) ? payload.value : [];

    let upserted = 0;
    for (const item of indicators.slice(0, 5)) {
        if (!item?.IndicatorCode || !item?.IndicatorName) continue;
        const externalId = `who-${item.IndicatorCode}-${new Date().getUTCFullYear()}`;
        await db.query(
            `INSERT INTO official_alerts (
                source, external_id, disease_name, category, severity,
                state_code, county_name, city_name, metric_label, metric_value,
                summary, source_url, latitude, longitude, fetched_at
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
            ON CONFLICT (source, external_id) DO UPDATE SET
                disease_name = EXCLUDED.disease_name,
                summary = EXCLUDED.summary,
                fetched_at = NOW()`,
            [
                'WHO',
                externalId,
                item.IndicatorName,
                'Surveillance',
                'Moderate',
                null,
                null,
                null,
                'WHO GHO Indicator',
                item.IndicatorCode,
                `WHO Global Health Observatory indicator (${item.IndicatorCode}): ${item.IndicatorName}.`,
                'https://ghoapi.azureedge.net/api',
                39.8283,
                -98.5795,
            ]
        );
        upserted += 1;
    }

    return upserted;
}

export async function syncAllOfficialAlerts(db, fetchImpl = fetch) {
    const [cdcCount, whoCount] = await Promise.all([
        syncCdcAlerts(db, fetchImpl),
        syncWhoAlerts(db, fetchImpl),
    ]);
    return { cdcCount, whoCount, total: cdcCount + whoCount };
}
