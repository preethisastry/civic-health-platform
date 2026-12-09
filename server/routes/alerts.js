import { Router } from 'express';
import { requireModerator } from '../middleware/auth.js';
import { syncAllOfficialAlerts } from '../services/healthSync.js';

const VALID_SOURCES = new Set(['CDC', 'WHO']);
const VALID_CATEGORIES = new Set(['Epidemic', 'Pandemic', 'Seasonal', 'Surveillance']);
const VALID_SEVERITIES = new Set(['Low', 'Moderate', 'High', 'Critical']);

export function createAlertsRouter(db) {
    const router = Router();

    router.get('/', async (req, res, next) => {
        try {
            const conditions = [];
            const params = [];
            const includeNational = req.query.includeNational !== 'false';

            const addFilter = (col, val, transform = (v) => v) => {
                if (!val) return;
                params.push(transform(val.toString().trim()));
                conditions.push(`${col} = $${params.length}`);
            };

            addFilter('source', req.query.source, (v) => v.toUpperCase());
            addFilter('severity', req.query.severity);
            addFilter('category', req.query.category);

            if (req.query.state) {
                params.push(req.query.state.toString().trim().toUpperCase());
                if (includeNational) {
                    conditions.push(`(state_code = $${params.length} OR state_code IS NULL)`);
                } else {
                    conditions.push(`state_code = $${params.length}`);
                }
            }

            if (req.query.county) {
                params.push(req.query.county.toString().trim());
                conditions.push(`(LOWER(county_name) = LOWER($${params.length}) OR county_name IS NULL)`);
            }

            if (req.query.q) {
                params.push(`%${req.query.q.toString().trim()}%`);
                conditions.push(
                    `(disease_name ILIKE $${params.length} OR summary ILIKE $${params.length} OR city_name ILIKE $${params.length})`
                );
            }

            const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
            const result = await db.query(
                `SELECT id, source, external_id, disease_name, category, severity,
                        state_code, county_name, city_name, metric_label, metric_value,
                        summary, source_url, latitude, longitude, published_at, fetched_at
                 FROM official_alerts
                 ${whereClause}
                 ORDER BY
                   CASE WHEN state_code IS NOT NULL THEN 0 ELSE 1 END,
                   published_at DESC,
                   id DESC`,
                params
            );

            return res.json({ alerts: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/sync', async (_req, res, next) => {
        try {
            const result = await syncAllOfficialAlerts(db);
            return res.json({ ok: true, ...result });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/', requireModerator, async (req, res, next) => {
        try {
            const {
                source,
                external_id,
                disease_name,
                category,
                severity,
                state_code,
                county_name,
                city_name,
                metric_label,
                metric_value,
                summary,
                source_url,
                latitude,
                longitude,
            } = req.body ?? {};

            if (
                !VALID_SOURCES.has(source) ||
                !external_id?.trim() ||
                !disease_name?.trim() ||
                !VALID_CATEGORIES.has(category) ||
                !VALID_SEVERITIES.has(severity) ||
                !summary?.trim() ||
                !Number.isFinite(Number(latitude)) ||
                !Number.isFinite(Number(longitude))
            ) {
                return res.status(400).json({ error: 'Invalid or missing official alert fields' });
            }

            const result = await db.query(
                `INSERT INTO official_alerts (
                    source, external_id, disease_name, category, severity,
                    state_code, county_name, city_name, metric_label, metric_value,
                    summary, source_url, latitude, longitude
                )
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                RETURNING *`,
                [
                    source,
                    external_id.trim(),
                    disease_name.trim(),
                    category,
                    severity,
                    state_code ? state_code.trim().toUpperCase() : null,
                    county_name?.trim() || null,
                    city_name?.trim() || null,
                    metric_label?.trim() || null,
                    metric_value?.trim() || null,
                    summary.trim(),
                    source_url?.trim() || null,
                    Number(latitude),
                    Number(longitude),
                ]
            );

            return res.status(201).json({ alert: result.rows[0] });
        } catch (err) {
            return next(err);
        }
    });

    return router;
}
