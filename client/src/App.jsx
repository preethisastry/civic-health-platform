import { useEffect, useState } from 'react';

async function api(path, options = {}) {
    const res = await fetch(path, {
        credentials: 'include',
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        },
        ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
}

function formatCountyLabel(countyName) {
    if (!countyName) return '';
    if (/(County|Parish|Borough|Census Area|Municipality)$/i.test(countyName)) {
        return countyName;
    }
    return `${countyName} County`;
}

export default function App() {
    const [health, setHealth] = useState(null);
    const [user, setUser] = useState(null);
    const [authMode, setAuthMode] = useState('login');
    const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
    const [authError, setAuthError] = useState('');

    const [states, setStates] = useState([]);
    const [counties, setCounties] = useState([]);
    const [cities, setCities] = useState([]);
    const [selectedState, setSelectedState] = useState('');
    const [selectedCounty, setSelectedCounty] = useState('');
    const [selectedCity, setSelectedCity] = useState('');
    const [includeNational, setIncludeNational] = useState(true);

    const [alerts, setAlerts] = useState([]);
    const [reports, setReports] = useState([]);
    const [communityHealth, setCommunityHealth] = useState(null);
    const [communityHealthLoading, setCommunityHealthLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncMessage, setSyncMessage] = useState('');

    const [reportForm, setReportForm] = useState({
        title: '',
        description: '',
        category: 'Symptom Cluster',
        severity: 'Moderate',
    });
    const [reportState, setReportState] = useState('');
    const [reportCounty, setReportCounty] = useState('');
    const [reportCity, setReportCity] = useState('');
    const [reportCounties, setReportCounties] = useState([]);
    const [reportCities, setReportCities] = useState([]);
    const [reportError, setReportError] = useState('');

    async function loadData(
        stateFilter = selectedState,
        countyFilter = selectedCounty,
        cityFilter = selectedCity,
        nationalFlag = includeNational
    ) {
        const alertParams = new URLSearchParams();
        if (stateFilter) alertParams.set('state', stateFilter);
        if (countyFilter) alertParams.set('county', countyFilter);
        alertParams.set('includeNational', String(nationalFlag));

        const reportParams = new URLSearchParams();
        if (stateFilter) reportParams.set('state', stateFilter);
        if (countyFilter) reportParams.set('county', countyFilter);
        if (cityFilter) reportParams.set('city', cityFilter);

        const [alertsData, reportsData] = await Promise.all([
            api(`/api/alerts?${alertParams.toString()}`),
            api(`/api/reports${reportParams.toString() ? `?${reportParams.toString()}` : ''}`),
        ]);
        setAlerts(alertsData.alerts || []);
        setReports(reportsData.reports || []);
    }

    useEffect(() => {
        api('/api/health').then(setHealth).catch(() => setHealth({ status: 'error' }));
        api('/api/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null));
        api('/api/locations/states').then((d) => setStates(d.states || [])).catch(() => {});
        loadData('', '', '', true).catch(() => {});
    }, []);

    useEffect(() => {
        setSelectedCounty('');
        setSelectedCity('');
        setCities([]);
        setReportState(selectedState);
        if (!selectedState) {
            setCounties([]);
            loadData('', '', '', includeNational).catch(() => {});
            return;
        }
        api(`/api/locations/counties?state=${encodeURIComponent(selectedState)}`)
            .then((d) => setCounties(d.counties || []))
            .catch(() => setCounties([]));
        loadData(selectedState, '', '', includeNational).catch(() => {});
    }, [selectedState]);

    useEffect(() => {
        setSelectedCity('');
        setReportCounty(selectedCounty);
        if (!selectedState || !selectedCounty) {
            setCities([]);
            loadData(selectedState, '', '', includeNational).catch(() => {});
            return;
        }
        api(
            `/api/locations/cities?state=${encodeURIComponent(selectedState)}&county=${encodeURIComponent(selectedCounty)}`
        )
            .then((d) => setCities(d.cities || []))
            .catch(() => setCities([]));
        loadData(selectedState, selectedCounty, '', includeNational).catch(() => {});
    }, [selectedCounty]);

    useEffect(() => {
        setReportCity(selectedCity);
        loadData(selectedState, selectedCounty, selectedCity, includeNational).catch(() => {});
    }, [selectedCity]);

    useEffect(() => {
        loadData(selectedState, selectedCounty, selectedCity, includeNational).catch(() => {});
    }, [includeNational]);

    useEffect(() => {
        if (!reportState) {
            setReportCounties([]);
            setReportCounty('');
            setReportCities([]);
            setReportCity('');
            return;
        }
        api(`/api/locations/counties?state=${encodeURIComponent(reportState)}`)
            .then((d) => setReportCounties(d.counties || []))
            .catch(() => setReportCounties([]));
    }, [reportState]);

    useEffect(() => {
        if (!reportState || !reportCounty) {
            setReportCities([]);
            setReportCity('');
            return;
        }
        api(
            `/api/locations/cities?state=${encodeURIComponent(reportState)}&county=${encodeURIComponent(reportCounty)}`
        )
            .then((d) => setReportCities(d.cities || []))
            .catch(() => setReportCities([]));
    }, [reportState, reportCounty]);

    const selectedCountyObj = counties.find((c) => c.county_name === selectedCounty);
    const selectedCityObj = cities.find((c) => c.city_name === selectedCity);

    useEffect(() => {
        if (!selectedState) {
            setCommunityHealth(null);
            return;
        }
        const params = new URLSearchParams({ state: selectedState });
        if (selectedCountyObj?.fips_code) {
            params.set('fips', selectedCountyObj.fips_code);
        }
        if (selectedCityObj) {
            params.set('lat', String(selectedCityObj.latitude));
            params.set('lng', String(selectedCityObj.longitude));
        }

        setCommunityHealthLoading(true);
        api(`/api/community-health?${params.toString()}`)
            .then(setCommunityHealth)
            .catch(() => setCommunityHealth(null))
            .finally(() => setCommunityHealthLoading(false));
    }, [selectedState, selectedCountyObj?.fips_code, selectedCityObj?.id]);

    async function handleSyncAlerts() {
        setSyncing(true);
        setSyncMessage('');
        try {
            const res = await api('/api/alerts/sync', { method: 'POST' });
            setSyncMessage(`Synced ${res.cdcCount} CDC + ${res.whoCount} WHO live alerts.`);
            await loadData();
        } catch (err) {
            setSyncMessage(`Sync failed: ${err.message}`);
        } finally {
            setSyncing(false);
        }
    }

    async function handleAuthSubmit(e) {
        e.preventDefault();
        setAuthError('');
        try {
            const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
            const data = await api(endpoint, {
                method: 'POST',
                body: JSON.stringify(authForm),
            });
            setUser(data.user);
            setAuthForm({ name: '', email: '', password: '' });
        } catch (err) {
            setAuthError(err.message);
        }
    }

    async function handleLogout() {
        await api('/api/auth/logout', { method: 'POST' });
        setUser(null);
    }

    async function handleCreateReport(e) {
        e.preventDefault();
        setReportError('');
        if (!reportState || !reportCounty || !reportCity) {
            setReportError('Select a state, county, and city.');
            return;
        }
        const cityObj = reportCities.find((c) => c.city_name === reportCity);
        try {
            await api('/api/reports', {
                method: 'POST',
                body: JSON.stringify({
                    ...reportForm,
                    state_code: reportState,
                    county_name: reportCounty,
                    city_name: reportCity,
                    latitude: cityObj?.latitude,
                    longitude: cityObj?.longitude,
                }),
            });
            setReportForm({ title: '', description: '', category: 'Symptom Cluster', severity: 'Moderate' });
            await loadData();
        } catch (err) {
            setReportError(err.message);
        }
    }

    async function handleUpvote(id) {
        try {
            await api(`/api/reports/${id}/upvote`, { method: 'POST' });
            await loadData();
        } catch (err) {
            setReportError(err.message);
        }
    }

    async function handleStatusChange(id, status) {
        await api(`/api/reports/${id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
        });
        await loadData();
    }

    return (
        <div className="container">
            <header className="header">
                <div className="brand">
                    <h1>PulseMap US</h1>
                    <p>
                        Civic Health Surveillance &amp; Community Reporting • API:{' '}
                        <strong>{health?.status || 'checking...'}</strong>
                    </p>
                </div>
                <div className="meta">
                    <button onClick={handleSyncAlerts} disabled={syncing}>
                        {syncing ? 'Syncing CDC & WHO...' : 'Sync Live CDC & WHO Alerts'}
                    </button>
                    {user ? (
                        <>
                            <span>
                                Signed in as <strong>{user.name}</strong> ({user.role})
                            </span>
                            <button className="secondary" onClick={handleLogout}>
                                Sign out
                            </button>
                        </>
                    ) : (
                        <span className="badge">Guest Mode</span>
                    )}
                </div>
            </header>

            {syncMessage && (
                <p style={{ marginTop: '-0.75rem', marginBottom: '1rem', fontSize: '0.9rem', color: '#0f172a' }}>
                    {syncMessage}
                </p>
            )}

            <section className="card" style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <h2 style={{ marginBottom: '0.5rem' }}>US Location Filter (States, Counties &amp; Cities)</h2>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 500 }}>
                        <input
                            type="checkbox"
                            checked={includeNational}
                            onChange={(e) => setIncludeNational(e.target.checked)}
                        />
                        Include national/global alerts
                    </label>
                </div>

                <div className="grid">
                    <div className="form-row">
                        <label htmlFor="state-select">State ({states.length})</label>
                        <select
                            id="state-select"
                            value={selectedState}
                            onChange={(e) => setSelectedState(e.target.value)}
                        >
                            <option value="">All US States</option>
                            {states.map((s) => (
                                <option key={s.state_code} value={s.state_code}>
                                    {s.state_name} ({s.state_code})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="form-row">
                        <label htmlFor="county-select">County ({counties.length})</label>
                        <select
                            id="county-select"
                            value={selectedCounty}
                            onChange={(e) => setSelectedCounty(e.target.value)}
                            disabled={!selectedState}
                        >
                            <option value="">All Counties</option>
                            {counties.map((c) => (
                                <option key={c.county_name} value={c.county_name}>
                                    {c.county_name} {c.fips_code ? `(FIPS ${c.fips_code})` : ''}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="form-row">
                        <label htmlFor="city-select">City ({cities.length})</label>
                        <select
                            id="city-select"
                            value={selectedCity}
                            onChange={(e) => setSelectedCity(e.target.value)}
                            disabled={!selectedCounty}
                        >
                            <option value="">Select City</option>
                            {cities.map((c) => (
                                <option key={c.id} value={c.city_name}>
                                    {c.city_name}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {(selectedState || selectedCountyObj || selectedCityObj) && (
                    <div className="meta" style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid #f1f5f9' }}>
                        <strong>Selected Location:</strong>
                        <span>
                            {[selectedCityObj?.city_name, formatCountyLabel(selectedCountyObj?.county_name), selectedState]
                                .filter(Boolean)
                                .join(', ')}
                        </span>
                        {selectedCountyObj?.fips_code && <span className="badge">FIPS {selectedCountyObj.fips_code}</span>}
                        {selectedCityObj && (
                            <span className="badge">
                                {Number(selectedCityObj.latitude).toFixed(4)}, {Number(selectedCityObj.longitude).toFixed(4)}
                            </span>
                        )}
                    </div>
                )}
            </section>

            {selectedState && (
                <section className="card" style={{ marginBottom: '1.25rem' }}>
                    <h2>
                        Local Community Health &amp; Environment
                        {communityHealthLoading ? ' (Loading...)' : ''}
                    </h2>
                    <div className="grid">
                        <div className="item" style={{ borderTop: 'none', paddingTop: 0 }}>
                            <strong>Live Air Quality (Open-Meteo)</strong>
                            {communityHealth?.airQuality ? (
                                <div style={{ marginTop: '0.4rem', fontSize: '0.9rem' }}>
                                    <div className="meta">
                                        <span className="badge">US AQI: {communityHealth.airQuality.us_aqi}</span>
                                        <span>PM2.5: {communityHealth.airQuality.pm2_5} µg/m³</span>
                                        <span>PM10: {communityHealth.airQuality.pm10} µg/m³</span>
                                        <span>Ozone: {communityHealth.airQuality.ozone} µg/m³</span>
                                    </div>
                                </div>
                            ) : (
                                <p style={{ margin: '0.4rem 0 0', fontSize: '0.88rem', color: '#475569' }}>
                                    Select a city to view live local air quality.
                                </p>
                            )}
                        </div>

                        <div className="item" style={{ borderTop: 'none', paddingTop: 0 }}>
                            <strong>County Health Profile (CDC PLACES)</strong>
                            {communityHealth?.countyHealth ? (
                                <div style={{ marginTop: '0.4rem', fontSize: '0.88rem' }}>
                                    <div className="meta" style={{ marginBottom: '0.35rem' }}>
                                        <span className="badge">
                                            {formatCountyLabel(communityHealth.countyHealth.county)} ({communityHealth.countyHealth.year})
                                        </span>
                                        {communityHealth.countyHealth.population && (
                                            <span>
                                                Pop: {communityHealth.countyHealth.population.toLocaleString()}
                                            </span>
                                        )}
                                    </div>
                                    {communityHealth.countyHealth.measures.slice(0, 5).map((m) => (
                                        <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}>
                                            <span>{m.label}</span>
                                            <strong>
                                                {m.value}
                                                {m.unit}
                                            </strong>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p style={{ margin: '0.4rem 0 0', fontSize: '0.88rem', color: '#475569' }}>
                                    Select a county to view CDC PLACES community health indicators.
                                </p>
                            )}
                        </div>

                        <div className="item" style={{ borderTop: 'none', paddingTop: 0 }}>
                            <strong>Recent Food Recalls in {selectedState} (openFDA)</strong>
                            {communityHealth?.fdaRecalls?.length > 0 ? (
                                <div style={{ marginTop: '0.4rem', fontSize: '0.85rem' }}>
                                    {communityHealth.fdaRecalls.slice(0, 3).map((rec) => (
                                        <div key={rec.recall_number} style={{ marginBottom: '0.5rem' }}>
                                            <span className="badge">{rec.classification}</span>{' '}
                                            <strong>{rec.recall_number}</strong>
                                            <div style={{ color: '#475569', marginTop: '0.15rem' }}>
                                                {rec.reason_for_recall?.slice(0, 120)}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p style={{ margin: '0.4rem 0 0', fontSize: '0.88rem', color: '#475569' }}>
                                    No recent food recalls returned for {selectedState}.
                                </p>
                            )}
                        </div>
                    </div>
                </section>
            )}

            <div className="grid">
                <section className="card">
                    <h2>Official Health Alerts ({alerts.length})</h2>
                    {alerts.length === 0 ? (
                        <p>
                            No official alerts for this filter. Click <strong>Sync Live CDC &amp; WHO Alerts</strong> above
                            to fetch the latest real surveillance data.
                        </p>
                    ) : (
                        alerts.map((a) => (
                            <div key={a.id} className="item">
                                <strong>{a.disease_name}</strong>
                                <div className="meta">
                                    <span className="badge">{a.source}</span>
                                    <span className={`badge ${a.severity}`}>{a.severity}</span>
                                    <span>
                                        {[a.city_name, a.county_name, a.state_code].filter(Boolean).join(', ') ||
                                            'National / Global'}
                                    </span>
                                    {a.metric_value && <span className="badge">{a.metric_value}</span>}
                                </div>
                                <p style={{ margin: '0.4rem 0 0', fontSize: '0.9rem' }}>{a.summary}</p>
                            </div>
                        ))
                    )}
                </section>

                {reports.length > 0 && (
                    <section className="card">
                        <h2>Community Reports ({reports.length})</h2>
                        {reports.map((r) => (
                            <div key={r.id} className="item">
                                <strong>{r.title}</strong>
                                <div className="meta">
                                    <span className={`badge ${r.severity}`}>{r.severity}</span>
                                    <span className={`badge ${r.status}`}>{r.status}</span>
                                    <span>
                                        {r.city_name}, {formatCountyLabel(r.county_name)}, {r.state_code}
                                    </span>
                                </div>
                                <p style={{ margin: '0.4rem 0', fontSize: '0.9rem' }}>{r.description}</p>
                                <div className="meta">
                                    <button
                                        className="secondary"
                                        disabled={!user}
                                        onClick={() => handleUpvote(r.id)}
                                    >
                                        {r.user_upvoted ? '▲ Upvoted' : '△ Upvote'} ({r.upvotes})
                                    </button>
                                    {user?.role === 'moderator' && (
                                        <select
                                            aria-label="Report status"
                                            value={r.status}
                                            onChange={(e) => handleStatusChange(r.id, e.target.value)}
                                        >
                                            <option value="Reported">Reported</option>
                                            <option value="Under Review">Under Review</option>
                                            <option value="Verified">Verified</option>
                                            <option value="Resolved">Resolved</option>
                                        </select>
                                    )}
                                </div>
                            </div>
                        ))}
                    </section>
                )}
            </div>

            <div className="grid" style={{ marginTop: '1.25rem' }}>
                {!user ? (
                    <section className="card">
                        <h2>{authMode === 'login' ? 'Sign In' : 'Create Account'}</h2>
                        <form onSubmit={handleAuthSubmit}>
                            {authMode === 'register' && (
                                <div className="form-row">
                                    <label>Name</label>
                                    <input
                                        required
                                        value={authForm.name}
                                        onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                                    />
                                </div>
                            )}
                            <div className="form-row">
                                <label>Email</label>
                                <input
                                    type="email"
                                    required
                                    value={authForm.email}
                                    onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                                />
                            </div>
                            <div className="form-row">
                                <label>Password</label>
                                <input
                                    type="password"
                                    required
                                    value={authForm.password}
                                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                                />
                            </div>
                            <div className="meta">
                                <button type="submit">
                                    {authMode === 'login' ? 'Sign In' : 'Register'}
                                </button>
                                <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
                                >
                                    {authMode === 'login' ? 'Need an account?' : 'Have an account?'}
                                </button>
                            </div>
                            {authError && <p className="error">{authError}</p>}
                        </form>
                    </section>
                ) : (
                    <section className="card">
                        <h2>Submit Community Report</h2>
                        <form onSubmit={handleCreateReport}>
                            <div className="form-row">
                                <label>State</label>
                                <select
                                    required
                                    value={reportState}
                                    onChange={(e) => {
                                        setReportState(e.target.value);
                                        setReportCounty('');
                                        setReportCity('');
                                    }}
                                >
                                    <option value="">Select State</option>
                                    {states.map((s) => (
                                        <option key={s.state_code} value={s.state_code}>
                                            {s.state_name} ({s.state_code})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-row">
                                <label>County</label>
                                <select
                                    required
                                    value={reportCounty}
                                    disabled={!reportState}
                                    onChange={(e) => {
                                        setReportCounty(e.target.value);
                                        setReportCity('');
                                    }}
                                >
                                    <option value="">Select County</option>
                                    {reportCounties.map((c) => (
                                        <option key={c.county_name} value={c.county_name}>
                                            {c.county_name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-row">
                                <label>City</label>
                                <select
                                    required
                                    value={reportCity}
                                    disabled={!reportCounty}
                                    onChange={(e) => setReportCity(e.target.value)}
                                >
                                    <option value="">Select City</option>
                                    {reportCities.map((c) => (
                                        <option key={c.id} value={c.city_name}>
                                            {c.city_name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-row">
                                <label>Title</label>
                                <input
                                    required
                                    value={reportForm.title}
                                    onChange={(e) => setReportForm({ ...reportForm, title: e.target.value })}
                                />
                            </div>
                            <div className="form-row">
                                <label>Category</label>
                                <select
                                    value={reportForm.category}
                                    onChange={(e) => setReportForm({ ...reportForm, category: e.target.value })}
                                >
                                    <option value="Symptom Cluster">Symptom Cluster</option>
                                    <option value="Localized Outbreak">Localized Outbreak</option>
                                    <option value="Supply Shortage">Supply Shortage</option>
                                    <option value="Environmental Hazard">Environmental Hazard</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>
                            <div className="form-row">
                                <label>Severity</label>
                                <select
                                    value={reportForm.severity}
                                    onChange={(e) => setReportForm({ ...reportForm, severity: e.target.value })}
                                >
                                    <option value="Low">Low</option>
                                    <option value="Moderate">Moderate</option>
                                    <option value="High">High</option>
                                    <option value="Critical">Critical</option>
                                </select>
                            </div>
                            <div className="form-row">
                                <label>Description</label>
                                <textarea
                                    required
                                    rows={3}
                                    value={reportForm.description}
                                    onChange={(e) =>
                                        setReportForm({ ...reportForm, description: e.target.value })
                                    }
                                />
                            </div>
                            <button type="submit">Submit Report</button>
                            {reportError && <p className="error">{reportError}</p>}
                        </form>
                    </section>
                )}
            </div>
        </div>
    );
}
