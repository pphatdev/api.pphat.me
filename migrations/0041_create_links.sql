-- Migration: 0041_create_links
-- Private, per-user saved links ("Quick links" in notes.pphat.me).
-- The API stores what the user typed; it never fetches the URL (no SSRF surface).

CREATE TABLE IF NOT EXISTS links (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url         TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL DEFAULT '',
    pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    UNIQUE (user_id, url)
);

-- "My links": pinned first, most recently changed next.
CREATE INDEX IF NOT EXISTS idx_links_user_pinned_updated ON links(user_id, pinned DESC, updated_at DESC);
-- Category chips and category filter.
CREATE INDEX IF NOT EXISTS idx_links_user_category ON links(user_id, category);
