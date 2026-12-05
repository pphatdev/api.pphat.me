-- Migration: 0043_link_folder_colors
-- Per-user colour for a link folder (category). No row = default colour.
-- `color` is a palette key validated by the API, never raw CSS.

CREATE TABLE IF NOT EXISTS link_folder_colors (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category    TEXT NOT NULL,
    color       TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (user_id, category)
);
