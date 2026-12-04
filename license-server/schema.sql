-- Run this once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run

CREATE TABLE IF NOT EXISTS activation_codes (
    code         TEXT PRIMARY KEY,
    status       TEXT NOT NULL DEFAULT 'unused',   -- 'unused' | 'active'
    device_id    TEXT,
    activated_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activation_codes_device_id
    ON activation_codes (device_id);
