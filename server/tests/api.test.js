import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { loadUsLocationsFromCsv } from '../db/seed.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { getCommunityHealthSnapshot } from '../services/communityHealth.js';

function createMockDb(handlers = {}) {
    return {
        query: vi.fn(async (sql, params) => {
            if (typeof handlers.query === 'function') {
                return handlers.query(sql, params);
            }
            return { rows: [] };
        }),
    };
}

describe('US locations CSV dataset', () => {
    it('loads all US states, counties, and cities with FIPS codes', async () => {
        const rows = await loadUsLocationsFromCsv();
        const states = new Set(rows.map((r) => r.state_code));
        const counties = new Set(rows.map((r) => `${r.state_code}:${r.county_name}`));
        const withFips = rows.filter((r) => Boolean(r.fips_code));

        expect(rows.length).toBeGreaterThan(29000);
        expect(states.size).toBeGreaterThanOrEqual(51);
        expect(counties.size).toBeGreaterThan(3100);
        expect(withFips.length).toBeGreaterThan(28000);

        const la = rows.find((r) => r.state_code === 'CA' && r.city_name === 'Los Angeles');
        expect(la).toBeDefined();
        expect(la.county_name).toBe('Los Angeles');
        expect(la.fips_code).toBe('06037');
    });
});

describe('API routes', () => {
    it('GET /api/health returns 200 when DB is connected and 503 when disconnected', async () => {
        const okApp = createApp({ db: createMockDb({ query: async () => ({ rows: [{ '?column?': 1 }] }) }) });
        const okRes = await request(okApp).get('/api/health');
        expect(okRes.status).toBe(200);
        expect(okRes.body.status).toBe('ok');

        const errApp = createApp({
            db: createMockDb({
                query: async () => {
                    throw new Error('connection refused');
                },
            }),
        });
        const errRes = await request(errApp).get('/api/health');
        expect(errRes.status).toBe(503);
        expect(errRes.body.status).toBe('error');
    });

    it('auth flow: register, login, /me, and logout', async () => {
        const passwordHash = await bcrypt.hash('SecretPass123!', 10);
        const db = createMockDb({
            query: async (sql, params) => {
                if (sql.includes('FROM sessions s')) {
                    return {
                        rows: [{ id: 1, name: 'Test User', email: 'test@example.com', role: 'resident' }],
                    };
                }
                if (sql.includes('SELECT id FROM users WHERE email')) {
                    return { rows: [] };
                }
                if (sql.includes('INSERT INTO users')) {
                    return {
                        rows: [{ id: 1, name: params[0], email: params[1], role: 'resident' }],
                    };
                }
                if (sql.includes('SELECT id, name, email, role, password_hash FROM users')) {
                    return {
                        rows: [{ id: 1, name: 'Test User', email: params[0], role: 'resident', password_hash: passwordHash }],
                    };
                }
                return { rows: [] };
            },
        });

        const app = createApp({ db });

        const unauthMe = await request(app).get('/api/auth/me');
        expect(unauthMe.status).toBe(401);

        const regRes = await request(app)
            .post('/api/auth/register')
            .send({ name: 'Test User', email: 'test@example.com', password: 'SecretPass123!' });
        expect(regRes.status).toBe(201);
        expect(regRes.body.user.email).toBe('test@example.com');
        expect(regRes.headers['set-cookie']?.[0]).toContain(SESSION_COOKIE_NAME);

        const loginRes = await request(app)
            .post('/api/auth/login')
            .send({ email: 'test@example.com', password: 'SecretPass123!' });
        expect(loginRes.status).toBe(200);
        const cookie = loginRes.headers['set-cookie'];

        const meRes = await request(app).get('/api/auth/me').set('Cookie', cookie);
        expect(meRes.status).toBe(200);
        expect(meRes.body.user.role).toBe('resident');

        const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', cookie);
        expect(logoutRes.status).toBe(200);
        expect(logoutRes.body.ok).toBe(true);
    });

    it('locations endpoints validate params and return states, counties, and cities', async () => {
        const db = createMockDb({
            query: async (sql) => {
                if (sql.includes('SELECT DISTINCT state_code, state_name')) {
                    return { rows: [{ state_code: 'CA', state_name: 'California' }] };
                }
                if (sql.includes('GROUP BY state_code, county_name')) {
                    return { rows: [{ state_code: 'CA', county_name: 'Los Angeles', fips_code: '06037' }] };
                }
                return {
                    rows: [
                        {
                            id: 1,
                            state_code: 'CA',
                            state_name: 'California',
                            county_name: 'Los Angeles',
                            city_name: 'Los Angeles',
                            fips_code: '06037',
                            latitude: 34.0522,
                            longitude: -118.2437,
                        },
                    ],
                };
            },
        });

        const app = createApp({ db });

        const statesRes = await request(app).get('/api/locations/states');
        expect(statesRes.status).toBe(200);
        expect(statesRes.body.states).toHaveLength(1);

        const badCounties = await request(app).get('/api/locations/counties');
        expect(badCounties.status).toBe(400);

        const countiesRes = await request(app).get('/api/locations/counties?state=ca');
        expect(countiesRes.status).toBe(200);
        expect(countiesRes.body.counties[0].fips_code).toBe('06037');

        const citiesRes = await request(app).get('/api/locations/cities?state=CA&county=Los%20Angeles');
        expect(citiesRes.status).toBe(200);
        expect(citiesRes.body.cities[0].city_name).toBe('Los Angeles');
    });

    it('alerts & reports enforce roles and handle creation', async () => {
        const db = createMockDb({
            query: async (sql) => {
                if (sql.includes('FROM sessions s')) {
                    return { rows: [{ id: 2, name: 'Mod', email: 'mod@pulsemap.local', role: 'moderator' }] };
                }
                if (sql.includes('INSERT INTO official_alerts')) {
                    return { rows: [{ id: 10, disease_name: 'RSV Watch', source: 'CDC' }] };
                }
                if (sql.includes('INSERT INTO community_reports')) {
                    return { rows: [{ id: 20, title: 'Water advisory', status: 'Reported' }] };
                }
                if (sql.includes('UPDATE community_reports')) {
                    return { rows: [{ id: 20, status: 'Verified' }] };
                }
                return { rows: [] };
            },
        });

        const app = createApp({ db });

        const unauthAlert = await request(app).post('/api/alerts').send({});
        expect(unauthAlert.status).toBe(401);

        const modAlert = await request(app)
            .post('/api/alerts')
            .set('Cookie', [`${SESSION_COOKIE_NAME}=valid-mod-sid`])
            .send({
                source: 'CDC',
                external_id: 'cdc-rsv-01',
                disease_name: 'RSV Watch',
                category: 'Seasonal',
                severity: 'Moderate',
                summary: 'Elevated RSV positivity',
                latitude: 34.05,
                longitude: -118.24,
            });
        expect(modAlert.status).toBe(201);
        expect(modAlert.body.alert.disease_name).toBe('RSV Watch');

        const reportRes = await request(app)
            .post('/api/reports')
            .set('Cookie', [`${SESSION_COOKIE_NAME}=valid-mod-sid`])
            .send({
                title: 'Water advisory',
                description: 'Boil water notice issued',
                category: 'Environmental Hazard',
                severity: 'High',
                state_code: 'CA',
                county_name: 'Los Angeles',
                city_name: 'Los Angeles',
                latitude: 34.05,
                longitude: -118.24,
            });
        expect(reportRes.status).toBe(201);

        const statusRes = await request(app)
            .patch('/api/reports/20/status')
            .set('Cookie', [`${SESSION_COOKIE_NAME}=valid-mod-sid`])
            .send({ status: 'Verified' });
        expect(statusRes.status).toBe(200);
        expect(statusRes.body.report.status).toBe('Verified');
    });

    it('community-health route validates params and service aggregates sources', async () => {
        const app = createApp({ db: createMockDb() });
        const badRes = await request(app).get('/api/community-health');
        expect(badRes.status).toBe(400);

        const mockFetch = vi.fn(async (url) => {
            if (url.includes('chronicdata.cdc.gov')) {
                return {
                    ok: true,
                    json: async () => [
                        {
                            locationname: 'Cook',
                            stateabbr: 'IL',
                            locationid: '17031',
                            year: '2023',
                            totalpopulation: '5087072',
                            measureid: 'OBESITY',
                            short_question_text: 'Obesity',
                            measure: 'Obesity among adults',
                            category: 'Health Outcomes',
                            data_value: '31.0',
                            data_value_unit: '%',
                        },
                    ],
                };
            }
            if (url.includes('open-meteo.com')) {
                return {
                    ok: true,
                    json: async () => ({ current: { us_aqi: 39, pm2_5: 11.9, pm10: 12.5, ozone: 1.0, time: '2026-12-09T04:00' } }),
                };
            }
            return {
                ok: true,
                json: async () => ({
                    results: [
                        {
                            recall_number: 'H-0250-2027',
                            classification: 'Class I',
                            status: 'Ongoing',
                            report_date: '20261202',
                            product_description: 'Test product',
                            reason_for_recall: 'Test reason',
                        },
                    ],
                }),
            };
        });

        const snapshot = await getCommunityHealthSnapshot(
            { state: 'IL', fips: '17031', lat: 41.8858, lng: -87.6181 },
            mockFetch
        );
        expect(snapshot.countyHealth.county).toBe('Cook');
        expect(snapshot.airQuality.us_aqi).toBe(39);
        expect(snapshot.fdaRecalls).toHaveLength(1);
    });
});
