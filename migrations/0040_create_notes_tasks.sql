-- Migration: 0040_create_notes_tasks
-- Private, per-user daily notes and tasks (used by notes.pphat.me).
-- Every row belongs to exactly one user; the API never returns rows that
-- belong to someone else, admins included.

CREATE TABLE IF NOT EXISTS notes (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL DEFAULT '',
    content     TEXT NOT NULL DEFAULT '',
    pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

-- "My notes": pinned first, most recently edited next.
CREATE INDEX IF NOT EXISTS idx_notes_user_pinned_updated ON notes(user_id, pinned DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS tasks (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    -- Local calendar day (YYYY-MM-DD) the task is planned for; NULL = inbox / someday.
    due_date    TEXT,
    done        INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
    done_at     TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

-- Day view: tasks due on a day, plus open tasks carried over from earlier days.
CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON tasks(user_id, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_user_done ON tasks(user_id, done);
