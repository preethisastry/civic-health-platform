import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

export function createPool() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString && process.env.NODE_ENV !==
        'test') {
        throw new Error(
            'DATABASE_URL is not set. Configure PostgreSQL in server/.env'
        );
    }
    const useSsl = process.env.DB_SSL === 'true' ||
        process.env.PGSSLMODE === 'require';

    return new Pool({
        connectionString,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } }
            : {}),
    });
}

const pool = createPool();

export default pool;