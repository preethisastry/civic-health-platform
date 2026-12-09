import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { attachSessionUser } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createLocationsRouter } from './routes/locations.js';
import { createAlertsRouter } from './routes/alerts.js';
import { createReportsRouter } from './routes/reports.js';
import { createCommunityHealthRouter } from './routes/communityHealth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ db } = {}) {
    const app = express();

    app.set('trust proxy', 1);
    app.use(
        helmet({
            contentSecurityPolicy: false,
        })
    );
    app.use(
        cors({
            origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
            credentials: true,
        })
    );
    app.use(express.json({ limit: '1mb' }));
    app.use(cookieParser());

    if (process.env.NODE_ENV !== 'test') {
        app.use(
            '/api/',
            rateLimit({
                windowMs: 15 * 60 * 1000,
                max: 300,
                standardHeaders: true,
                legacyHeaders: false,
            })
        );
    }

    app.use(attachSessionUser(db));

    app.get('/api/health', async (_req, res) => {
        try {
            await db.query('SELECT 1');
            return res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
        } catch (err) {
            return res.status(503).json({ status: 'error', db: 'disconnected', error: err.message });
        }
    });

    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/locations', createLocationsRouter(db));
    app.use('/api/alerts', createAlertsRouter(db));
    app.use('/api/reports', createReportsRouter(db));
    app.use('/api/community-health', createCommunityHealthRouter());

    const clientDistDir = path.resolve(__dirname, '..', 'client', 'dist');
    if (fs.existsSync(clientDistDir)) {
        app.use(express.static(clientDistDir));
        app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
            res.sendFile(path.join(clientDistDir, 'index.html'));
        });
    }

    app.use((err, _req, res, _next) => {
        console.error(err);
        const status = err.status || 500;
        res.status(status).json({ error: err.message || 'Internal server error' });
    });

    return app;
}
