import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
    SESSION_COOKIE_NAME,
    generateSessionId,
    getSessionCookieOptions,
    requireAuth,
} from '../middleware/auth.js';

async function createSessionForUser(db, userId) {
    const sid = generateSessionId();
    const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    await db.query(
        `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)`,
        [sid, userId, expiresAt]
    );
    return sid;
}

export function createAuthRouter(db) {
    const router = Router();

    router.post('/register', async (req, res, next) => {
        try {
            const { name, email, password } = req.body ?? {};
            if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
                return res.status(400).json({
                    error: 'Name, valid email, and password (min 8 characters) are required',
                });
            }

            const normalizedEmail = email.trim().toLowerCase();
            const existing = await db.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
            if (existing.rows.length > 0) {
                return res.status(409).json({ error: 'An account with this email already exists' });
            }

            const passwordHash = await bcrypt.hash(password, 10);
            const inserted = await db.query(
                `INSERT INTO users (name, email, password_hash, role)
                 VALUES ($1, $2, $3, 'resident')
                 RETURNING id, name, email, role`,
                [name.trim(), normalizedEmail, passwordHash]
            );

            const user = inserted.rows[0];
            const sid = await createSessionForUser(db, user.id);
            res.cookie(SESSION_COOKIE_NAME, sid, getSessionCookieOptions());
            return res.status(201).json({ user });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/login', async (req, res, next) => {
        try {
            const { email, password } = req.body ?? {};
            if (!email?.trim() || !password) {
                return res.status(400).json({ error: 'Email and password are required' });
            }

            const normalizedEmail = email.trim().toLowerCase();
            const result = await db.query(
                `SELECT id, name, email, role, password_hash FROM users WHERE email = $1`,
                [normalizedEmail]
            );

            const userRow = result.rows[0];
            if (!userRow) {
                return res.status(401).json({ error: 'Invalid email or password' });
            }

            const valid = await bcrypt.compare(password, userRow.password_hash);
            if (!valid) {
                return res.status(401).json({ error: 'Invalid email or password' });
            }

            const sid = await createSessionForUser(db, userRow.id);
            res.cookie(SESSION_COOKIE_NAME, sid, getSessionCookieOptions());

            return res.json({
                user: { id: userRow.id, name: userRow.name, email: userRow.email, role: userRow.role },
            });
        } catch (err) {
            return next(err);
        }
    });

    router.post('/logout', async (req, res, next) => {
        try {
            const sid = req.cookies?.[SESSION_COOKIE_NAME];
            if (sid) {
                await db.query('DELETE FROM sessions WHERE id = $1', [sid]);
            }
            res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
            return res.json({ ok: true });
        } catch (err) {
            return next(err);
        }
    });

    router.get('/me', requireAuth, (req, res) => {
        return res.json({ user: req.user });
    });

    return router;
}
