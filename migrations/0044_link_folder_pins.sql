-- Migration: 0044_link_folder_pins
-- Per-user pinned link folders (categories). A row = pinned; clients list pinned folders first.

CREATE TABLE IF NOT EXISTS link_folder_pins (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category    TEXT NOT NULL,
    pinned_at   TEXT NOT NULL,
    PRIMARY KEY (user_id, category)
);
