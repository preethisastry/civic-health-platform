import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countiesdata } from '@nickgraffis/us-counties';
import pool from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseCsvLine(line) {
    const fields = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i += 1;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            fields.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    fields.push(current.trim());
    return fields;
}

function buildCountyFipsMap() {
    const map = new Map();
    for (const [fips, info] of countiesdata) {
        if (!info?.s || !info?.n) continue;
        const key = `${info.s.toUpperCase()}:${info.n.toLowerCase()}`;
        if (!map.has(key)) {
            map.set(key, fips);
        }
    }
    return map;
}

function normalizeCountyLookupKey(stateCode, countyName) {
    const cleaned = countyName
        .replace(/\s+(County|Parish|Borough|Census Area|Municipality|City and Borough)$/i, '')
        .trim()
        .toLowerCase();
    return `${stateCode.toUpperCase()}:${cleaned}`;
}

export async function loadUsLocationsFromCsv() {
    const csvPath = path.join(__dirname, 'data', 'us_cities.csv');
    const raw = await fs.readFile(csvPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    const fipsMap = buildCountyFipsMap();
    const seen = new Set();
    const rows = [];

    // Header: ID,STATE_CODE,STATE_NAME,CITY,COUNTY,LATITUDE,LONGITUDE
    for (let i = 1; i < lines.length; i += 1) {
        const line = lines[i].trim();
        if (!line) continue;

        const cols = parseCsvLine(line);
        if (cols.length < 7) continue;

        const [, stateCode, stateName, cityName, countyName, latStr, lngStr] = cols;
        const latitude = Number(latStr);
        const longitude = Number(lngStr);

        if (!stateCode || !stateName || !cityName || !countyName) continue;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

        const dedupeKey = `${stateCode}|${countyName}|${cityName}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const fipsCode =
            fipsMap.get(`${stateCode.toUpperCase()}:${countyName.toLowerCase()}`) ??
            fipsMap.get(normalizeCountyLookupKey(stateCode, countyName)) ??
            null;

        rows.push({
            state_code: stateCode.slice(0, 2).toUpperCase(),
            state_name: stateName,
            county_name: countyName,
            city_name: cityName,
            fips_code: fipsCode,
            latitude,
            longitude,
        });
    }

    return rows;
}

async function seedUsLocations(db) {
    const countRes = await db.query('SELECT COUNT(*)::int AS count FROM us_locations');
    const existingCount = countRes.rows[0]?.count ?? 0;

    if (existingCount >= 20000) {
        return;
    }

    const rows = await loadUsLocationsFromCsv();

    const BATCH_SIZE = 1000;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const batch = rows.slice(i, i + BATCH_SIZE);
        await db.query(
            `INSERT INTO us_locations (
                state_code, state_name, county_name, city_name, fips_code, latitude, longitude
            )
            SELECT * FROM UNNEST(
                $1::char(2)[],
                $2::varchar[],
                $3::varchar[],
                $4::varchar[],
                $5::varchar[],
                $6::double precision[],
                $7::double precision[]
            )
            ON CONFLICT (state_code, county_name, city_name)
            DO UPDATE SET fips_code = COALESCE(EXCLUDED.fips_code, us_locations.fips_code)`,
            [
                batch.map((r) => r.state_code),
                batch.map((r) => r.state_name),
                batch.map((r) => r.county_name),
                batch.map((r) => r.city_name),
                batch.map((r) => r.fips_code),
                batch.map((r) => r.latitude),
                batch.map((r) => r.longitude),
            ]
        );
    }
    console.log(`Seeded ${rows.length} US locations across all states, counties, and cities.`);
}

export async function initializeAndSeed(db = pool) {
    const schemaSql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
    await db.query(schemaSql);

    await seedUsLocations(db);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    initializeAndSeed()
        .then(() => {
            console.log('Database schema initialized and US locations loaded.');
            process.exit(0);
        })
        .catch((err) => {
            console.error('Database initialization failed:', err);
            process.exit(1);
        });
}
