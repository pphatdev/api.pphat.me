-- Migration: 0045_notes_domains
-- A user's own domain for the notes app (notes.pphat.me), served through Cloudflare for SaaS.
-- One domain per user; a hostname belongs to one user. Cloudflare ids are kept to check and remove it.

CREATE TABLE IF NOT EXISTS notes_domains (
    user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    hostname         TEXT NOT NULL UNIQUE,
    cf_hostname_id   TEXT,
    cf_route_id      TEXT,
    hostname_status  TEXT NOT NULL DEFAULT 'pending',
    ssl_status       TEXT NOT NULL DEFAULT 'initializing',
    ownership_name   TEXT,
    ownership_value  TEXT,
    errors           TEXT NOT NULL DEFAULT '[]',
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    checked_at       TEXT
);
