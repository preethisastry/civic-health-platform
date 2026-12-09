import 'dotenv/config';
import pool from './db/pool.js';
import { initializeAndSeed } from './db/seed.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 5001);

async function start() {
    await initializeAndSeed(pool);
    const app = createApp({ db: pool });
    app.listen(PORT, () => {
        console.log(`PulseMap US API listening on port ${PORT}`);
    });
}

start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
});