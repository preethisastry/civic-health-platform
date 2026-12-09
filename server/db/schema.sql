CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'resident' CHECK
      (role IN ('resident', 'moderator')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    
    CREATE TABLE IF NOT EXISTS sessions (
      id VARCHAR(128) PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON
      DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON
    sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON
    sessions(expires_at);
    
    CREATE TABLE IF NOT EXISTS us_locations (
      id SERIAL PRIMARY KEY,
      state_code CHAR(2) NOT NULL,
      state_name VARCHAR(80) NOT NULL,
      county_name VARCHAR(120) NOT NULL,
      city_name VARCHAR(120) NOT NULL,
      fips_code VARCHAR(10),
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      UNIQUE (state_code, county_name, city_name)
    );
    
    CREATE INDEX IF NOT EXISTS idx_us_locations_state ON
    us_locations(state_code);
    CREATE INDEX IF NOT EXISTS idx_us_locations_county ON
    us_locations(state_code, county_name);
    
    CREATE TABLE IF NOT EXISTS official_alerts (
      id SERIAL PRIMARY KEY,
      source VARCHAR(10) NOT NULL CHECK (source IN ('CDC',
      'WHO')),
      external_id VARCHAR(255) NOT NULL,
      disease_name VARCHAR(200) NOT NULL,
      category VARCHAR(40) NOT NULL CHECK (category IN
      ('Epidemic', 'Pandemic', 'Seasonal',
      'Surveillance')),
      severity VARCHAR(20) NOT NULL CHECK (severity IN
      ('Low', 'Moderate', 'High', 'Critical')),
      state_code CHAR(2),
      county_name VARCHAR(120),
      city_name VARCHAR(120),
      metric_label VARCHAR(120),
      metric_value VARCHAR(120),
      summary TEXT NOT NULL,
      source_url TEXT,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (source, external_id)
    );
    
    CREATE INDEX IF NOT EXISTS idx_official_alerts_geo ON
    official_alerts(state_code, county_name, city_name);
    CREATE INDEX IF NOT EXISTS idx_official_alerts_source
    ON official_alerts(source, severity);
    
    CREATE TABLE IF NOT EXISTS community_reports (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET
      NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT NOT NULL,
      category VARCHAR(60) NOT NULL CHECK (
        category IN ('Symptom Cluster', 'Localized
        Outbreak', 'Supply Shortage', 'Environmental
        Hazard', 'Other')
      ),
      severity VARCHAR(20) NOT NULL CHECK (severity IN
      ('Low', 'Moderate', 'High', 'Critical')),
      status VARCHAR(20) NOT NULL DEFAULT 'Reported' CHECK
      (
        status IN ('Reported', 'Under Review', 'Verified',
        'Resolved')
      ),
      state_code CHAR(2) NOT NULL,
      county_name VARCHAR(120) NOT NULL,
      city_name VARCHAR(120) NOT NULL,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      upvotes INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    
    CREATE INDEX IF NOT EXISTS idx_community_reports_geo ON
    community_reports(state_code, county_name, city_name);
    CREATE INDEX IF NOT EXISTS idx_community_reports_status
    ON community_reports(status);
    
    CREATE TABLE IF NOT EXISTS report_upvotes (
      report_id INTEGER NOT NULL REFERENCES
      community_reports(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON
      DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (report_id, user_id)
    );