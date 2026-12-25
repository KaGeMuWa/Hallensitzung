-- Basic settings of the hall and its furniture. There is one hall, so the
-- table holds exactly one row. All lengths are in centimetres.
CREATE TABLE settings (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    hall_length INTEGER NOT NULL DEFAULT 2412,
    hall_width INTEGER NOT NULL DEFAULT 1523,
    table_length INTEGER NOT NULL DEFAULT 160,
    table_width INTEGER NOT NULL DEFAULT 60,
    table_count INTEGER,
    chair_length INTEGER NOT NULL DEFAULT 45,
    chair_width INTEGER NOT NULL DEFAULT 45,
    chair_count INTEGER,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO settings DEFAULT VALUES;

-- Reusable table arrangements that events can copy into their floor plan
CREATE TABLE seating_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    layout JSONB NOT NULL DEFAULT '{"tables":[]}'::JSONB,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
