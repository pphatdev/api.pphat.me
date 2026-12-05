-- Migration: 0042_link_icons
-- A link's icon: the site's own logo (auto), a tech-stack logo, or an uploaded image.
-- Uploads are committed to a public GitHub assets repo; only the public URL is stored here.

ALTER TABLE links ADD COLUMN icon_kind TEXT NOT NULL DEFAULT 'auto' CHECK (icon_kind IN ('auto', 'tech', 'upload'));
ALTER TABLE links ADD COLUMN icon_tech_id INTEGER REFERENCES tech_stacks(id) ON DELETE SET NULL;
ALTER TABLE links ADD COLUMN icon_url TEXT;
