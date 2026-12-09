import { Router } from 'express';
import { getCommunityHealthSnapshot } from '../services/communityHealth.js';

export function createCommunityHealthRouter() {
    const router = Router();

    router.get('/', async (req, res, next) => {
        try {
            const state = req.query.state?.toString().trim().toUpperCase() || '';
            const fips = req.query.fips?.toString().trim() || '';
            const lat = req.query.lat;
            const lng = req.query.lng;

            if (!state && !fips && (!lat || !lng)) {
                return res.status(400).json({ error: 'Provide at least state, fips, or lat/lng' });
            }

            const snapshot = await getCommunityHealthSnapshot({ state, fips, lat, lng });
            return res.json(snapshot);
        } catch (err) {
            return next(err);
        }
    });

    return router;
}
