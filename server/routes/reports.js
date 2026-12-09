import { Router } from 'express';
import { requireAuth, requireModerator } from '../middleware/auth.js';

const VALID_CATEGORIES = new Set([
    'Symptom Cluster',
    'Localized Outbreak',
    'Supply Shortage',
    'Environmental Hazard',
    'Other',
]);
const VALID_SEVERITIES = new Set(['Low', 'Moderate', 'High', 'Critical']);
const VALID_STATUSES = new Set(['Reported', 'Under Review', 'Verified', 'Resolved']);

export function createReportsRouter(db) {
    const router = Router();

    router.get('/', async (req, res, next) => {
        try {
            const conditions = [];
            const params = [];

            if (req.query.status) {
                params.push(req.query.status.toString().trim());
                conditions.push(`cr.status = $${params.length}`);
            }
            if (req.query.severity) {
                params.push(req.query.severity.toString().trim());
                conditions.push(`cr.severity = $${params.length}`);
            }
            if (req.query.category) {
                params.push(req.query.category.toString().trim());
                conditions.push(`cr.category = $${params.length}`);
            }
            if (req.query.state) {
                params.push(req.query.state.toString().trim().toUpperCase());
                conditions.push(`cr.state_code = $${params.length}`);
            }
            if (req.query.county) {
                params.push(req.query.county.toString().trim());
                conditions.push(`LOWER(cr.county_name) = LOWER($${params.length})`);
            }
            if (req.query.city) {
                params.push(req.query.city.toString().trim());
                conditions.push(`LOWER(cr.city_name) = LOWER($${params.length})`);
            }
            if (req.query.q) {
                params.push(`%${req.query.q.toString().trim()}%`);
                conditions.push(
                    `(cr.title ILIKE $${params.length} OR cr.description ILIKE $${params.length} OR cr.city_name ILIKE $${params.length})`
                );
            }

            const userId = req.user?.id ?? null;
            params.push(userId);
            const userIdParam = `$${params.length}`;

            const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
            const result = await db.query(
                `SELECT cr.id, cr.user_id, cr.title, cr.description, cr.category, cr.severity, cr.status,
                        cr.state_code, cr.county_name, cr.city_name, cr.latitude, cr.longitude,
                        cr.upvotes, cr.created_at, cr.updated_at,
                        u.name AS author_name,
                        EXISTS (
                            SELECT 1 FROM report_upvotes ru
                            WHERE ru.report_id = cr.id AND ru.user_id = ${userIdParam}
                        ) AS user_upvoted
                 FROM community_reports cr
                 LEFT JOIN users u ON u.id = cr.user_id
                 ${whereClause}
                 ORDER BY cr.created_at DESC, cr.id DESC`,
                params
            );

            return res.json({ reports: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/', requireAuth, async (req, res, next) => {
        try {
            const {
                title,
                description,
                category,
                severity,
                state_code,
                county_name,
                city_name,
                latitude,
                longitude,
            } = req.body ?? {};

            if (
                !title?.trim() ||
                !description?.trim() ||
                !VALID_CATEGORIES.has(category) ||
                !VALID_SEVERITIES.has(severity) ||
                !state_code?.trim() ||
                !county_name?.trim() ||
                !city_name?.trim()
            ) {
                return res.status(400).json({ error: 'All report fields, category, severity, and location are required' });
            }

            let lat = Number(latitude);
            let lng = Number(longitude);
            const normalizedState = state_code.trim().toUpperCase();

            if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
                const loc = await db.query(
                    `SELECT latitude, longitude
                     FROM us_locations
                     WHERE state_code = $1 AND LOWER(county_name) = LOWER($2) AND LOWER(city_name) = LOWER($3)
                     LIMIT 1`,
                    [normalizedState, county_name.trim(), city_name.trim()]
                );
                if (loc.rows.length === 0) {
                    return res.status(400).json({ error: 'Valid coordinates or matching US location are required' });
                }
                lat = loc.rows[0].latitude;
                lng = loc.rows[0].longitude;
            }

            const result = await db.query(
                `INSERT INTO community_reports (
                    user_id, title, description, category, severity,
                    state_code, county_name, city_name, latitude, longitude
                )
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                RETURNING *`,
                [
                    req.user.id,
                    title.trim(),
                    description.trim(),
                    category,
                    severity,
                    normalizedState,
                    county_name.trim(),
                    city_name.trim(),
                    lat,
                    lng,
                ]
            );

            return res.status(201).json({ report: { ...result.rows[0], author_name: req.user.name, user_upvoted: false } });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/:id/upvote', requireAuth, async (req, res, next) => {
        try {
            const reportId = Number(req.params.id);
            if (!Number.isInteger(reportId) || reportId <= 0) {
                return res.status(400).json({ error: 'Invalid report ID' });
            }

            const existing = await db.query(
                'SELECT 1 FROM report_upvotes WHERE report_id = $1 AND user_id = $2',
                [reportId, req.user.id]
            );

            let userUpvoted;
            if (existing.rows.length > 0) {
                await db.query('DELETE FROM report_upvotes WHERE report_id = $1 AND user_id = $2', [
                    reportId,
                    req.user.id,
                ]);
                userUpvoted = false;
            } else {
                await db.query('INSERT INTO report_upvotes (report_id, user_id) VALUES ($1, $2)', [
                    reportId,
                    req.user.id,
                ]);
                userUpvoted = true;
            }

            const updated = await db.query(
                `UPDATE community_reports
                 SET upvotes = (SELECT COUNT(*)::int FROM report_upvotes WHERE report_id = $1),
                     updated_at = NOW()
                 WHERE id = $1
                 RETURNING id, upvotes`,
                [reportId]
            );

            if (updated.rows.length === 0) {
                return res.status(404).json({ error: 'Report not found' });
            }

            return res.json({
                id: updated.rows[0].id,
                upvotes: updated.rows[0].upvotes,
                user_upvoted: userUpvoted,
            });
        } catch (err) {
            return next(err);
        }
    });

    router.patch('/:id/status', requireModerator, async (req, res, next) => {
        try {
            const reportId = Number(req.params.id);
            const { status } = req.body ?? {};

            if (!Number.isInteger(reportId) || reportId <= 0) {
                return res.status(400).json({ error: 'Invalid report ID' });
            }
            if (!VALID_STATUSES.has(status)) {
                return res.status(400).json({ error: 'Invalid report status' });
            }

            const result = await db.query(
                `UPDATE community_reports
                 SET status = $1, updated_at = NOW()
                 WHERE id = $2
                 RETURNING *`,
                [status, reportId]
            );

            if (result.rows.length === 0) {
                return res.status(404).json({ error: 'Report not found' });
            }

            return res.json({ report: result.rows[0] });
        } catch (err) {
            return next(err);
        }
    });

    return router;
}
