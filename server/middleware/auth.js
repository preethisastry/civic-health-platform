import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'pulsemap_sid';

export function generateSessionId() {
    return crypto.randomBytes(32).toString('hex');
}

export function getSessionCookieOptions() {
    const ttlHours = Number(process.env.SESSION_TTL_HOURS || 168);
    const isProd = process.env.NODE_ENV === 'production';
    const secure = isProd && process.env.COOKIE_SECURE !== 'false';

    return {
        httpOnly: true,
        sameSite: 'lax',
        secure,
        path: '/',
        maxAge: ttlHours * 60 * 60 * 1000,
    };
}

export function attachSessionUser(db) {
    return async (req, _res, next) => {
        try {
            const sid = req.cookies?.[SESSION_COOKIE_NAME];
            if (!sid || !db) {
                req.user = null;
                return next();
            }

            const result = await db.query(
                `SELECT u.id, u.name, u.email, u.role
                 FROM sessions s
                 JOIN users u ON u.id = s.user_id
                 WHERE s.id = $1 AND s.expires_at > NOW()`,
                [sid]
            );

            req.user = result.rows[0] ?? null;
            return next();
        } catch (err) {
            return next(err);
        }
    };
}

export function requireAuth(req, res, next) {
    if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
    }
    return next();
}

export function requireModerator(req, res, next) {
    if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role !== 'moderator') {
        return res.status(403).json({ error: 'Moderator role required' });
    }
    return next();
}
