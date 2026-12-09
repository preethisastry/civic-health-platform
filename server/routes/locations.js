import { Router } from 'express';

export function createLocationsRouter(db) {
    const router = Router();

    router.get('/states', async (_req, res, next) => {
        try {
            const result = await db.query(
                `SELECT DISTINCT state_code, state_name
                 FROM us_locations
                 ORDER BY state_name ASC`
            );
            return res.json({ states: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    router.get('/counties', async (req, res, next) => {
        try {
            const state = req.query.state?.toString().trim().toUpperCase();
            if (!state || state.length !== 2) {
                return res.status(400).json({ error: 'Valid 2-letter state query parameter is required' });
            }

            const result = await db.query(
                `SELECT DISTINCT state_code, county_name, MIN(fips_code) AS fips_code
                 FROM us_locations
                 WHERE state_code = $1
                 GROUP BY state_code, county_name
                 ORDER BY county_name ASC`,
                [state]
            );
            return res.json({ counties: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    router.get('/cities', async (req, res, next) => {
        try {
            const state = req.query.state?.toString().trim().toUpperCase();
            const county = req.query.county?.toString().trim();

            if (!state || state.length !== 2) {
                return res.status(400).json({ error: 'Valid 2-letter state query parameter is required' });
            }

            const params = [state];
            let sql = `SELECT id, state_code, state_name, county_name, city_name, fips_code, latitude, longitude
                       FROM us_locations
                       WHERE state_code = $1`;

            if (county) {
                params.push(county);
                sql += ` AND LOWER(county_name) = LOWER($${params.length})`;
            }

            sql += ` ORDER BY city_name ASC`;

            const result = await db.query(sql, params);
            return res.json({ cities: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    router.get('/search', async (req, res, next) => {
        try {
            const q = req.query.q?.toString().trim();
            const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);

            if (!q) {
                return res.json({ locations: [] });
            }

            const pattern = `%${q}%`;
            const result = await db.query(
                `SELECT id, state_code, state_name, county_name, city_name, fips_code, latitude, longitude
                 FROM us_locations
                 WHERE city_name ILIKE $1 OR county_name ILIKE $1 OR state_name ILIKE $1 OR state_code ILIKE $1
                 ORDER BY
                   CASE WHEN city_name ILIKE $2 THEN 0 ELSE 1 END,
                   state_code ASC,
                   city_name ASC
                 LIMIT $3`,
                [pattern, `${q}%`, limit]
            );
            return res.json({ locations: result.rows });
        } catch (err) {
            return next(err);
        }
    });

    return router;
}
