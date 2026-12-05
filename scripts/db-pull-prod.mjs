// Copy the production database (Turso) into the local D1 used by `npm run dev`.
//
//   npm run db:pull-prod                 # asks before replacing local data
//   npm run db:pull-prod -- --yes        # no prompt
//   npm run db:pull-prod -- --skip=visitor_logs,chat_history
//   npm run db:pull-prod -- --include-auth
//
// Steps:
//   1. Read production (read-only) and write a SQL dump to backups/turso-prod-<ts>.sql
//   2. Export the current local D1 to backups/d1-local-<ts>.sql (your undo)
//   3. Wipe the local D1 and load the dump
//   4. Apply any migrations in this repo that production doesn't have yet
//   5. Compare row counts per table, production vs local
//
// Production is never written to. Credentials: TURSO_DATABASE_URL and
// TURSO_AUTH_TOKEN from the environment, .dev.vars or .env.
//
// By default the rows of refresh_tokens and email_otps are not copied (their
// tables are): production sessions and one-time codes have no use locally and
// shouldn't sit on a dev machine. --include-auth copies them too.
//
// Stop `npm run dev` / db:studio first: they hold the local SQLite file open.
import { createClient } from '@libsql/client';
import { closeSync, existsSync, mkdirSync, openSync, rmSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { loadEnvFile } from './turso/env.mjs';

const WRANGLER_BIN = join('node_modules', 'wrangler', 'bin', 'wrangler.js');
const BACKUPS_DIR = 'backups';
const LOCAL_D1_STATE = join('.wrangler', 'state', 'v3', 'd1');
const PAGE_ROWS = 1000;
const AUTH_TABLES = ['refresh_tokens', 'email_otps'];

// ---- Options ----------------------------------------------------------------
const argv = process.argv.slice(2);
const YES = argv.includes('--yes') || argv.includes('-y') || argv.includes('--force') || process.env.FORCE === '1';
const INCLUDE_AUTH = argv.includes('--include-auth');
const skipArg = argv.find((a) => a.startsWith('--skip='));
const SKIP_DATA = new Set([
    ...(INCLUDE_AUTH ? [] : AUTH_TABLES),
    ...(skipArg ? skipArg.slice('--skip='.length).split(',').map((s) => s.trim()).filter(Boolean) : []),
]);

if (!existsSync(WRANGLER_BIN)) fail(`wrangler not installed at ${WRANGLER_BIN}. Run \`npm install\`.`);

const env = { ...loadEnvFile('.env'), ...loadEnvFile('.dev.vars'), ...process.env };
if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
    fail('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set (environment, .dev.vars or .env).');
}

// ---- Helpers ----------------------------------------------------------------
function fail(message) {
    console.error(`\n[pull-prod] ${message}`);
    process.exit(1);
}

/** Run wrangler non-interactively (CI=1 skips its confirm prompts). */
function wrangler(args, { capture = false, allowFailure = false } = {}) {
    const r = spawnSync(process.execPath, [WRANGLER_BIN, ...args], {
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        encoding: 'utf8',
        // `d1 execute --file` prints one JSON result per statement; a full dump
        // overflows the 1 MB default and Node kills wrangler (exit 143).
        maxBuffer: 512 * 1024 * 1024,
        env: { ...process.env, CI: '1' },
    });
    if (r.status !== 0 && !allowFailure) {
        // wrangler reports SQL errors in stdout (JSON), other errors in stderr.
        if (capture) process.stderr.write(`${(r.stdout ?? '').slice(-2000)}\n${r.stderr ?? ''}`);
        fail(`wrangler ${args.slice(0, 3).join(' ')} failed (exit ${r.status}).`);
    }
    return r;
}

const quoteIdent = (name) => `"${name.replace(/"/g, '""')}"`;

/** One SQLite value as a SQL literal. */
function literal(value) {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
    if (typeof value === 'boolean') return value ? '1' : '0';
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        return `X'${Buffer.from(bytes).toString('hex')}'`;
    }
    return `'${String(value).replace(/'/g, "''")}'`;
}

async function wipeLocalD1() {
    if (!existsSync(LOCAL_D1_STATE)) return;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            rmSync(LOCAL_D1_STATE, { recursive: true, force: true });
            return;
        } catch (err) {
            if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(err.code) || attempt === 3) {
                fail(`Could not delete ${LOCAL_D1_STATE} (${err.code}). Stop \`npm run dev\`, db:studio and any SQLite viewer, then retry.`);
            }
            await new Promise((r) => setTimeout(r, 1000));
        }
    }
}

/** Parent tables before children, from the FK graph (self-references ignored). */
async function fkOrder(client, tables) {
    const names = new Set(tables);
    const deps = new Map();
    for (const t of tables) {
        const fks = (await client.execute(`PRAGMA foreign_key_list(${quoteIdent(t)})`)).rows;
        deps.set(t, new Set(fks.map((fk) => fk.table).filter((p) => p !== t && names.has(p))));
    }
    const order = [];
    const visiting = new Set();
    const visit = (t) => {
        if (order.includes(t) || visiting.has(t)) return; // a cycle is left to defer_foreign_keys
        visiting.add(t);
        for (const parent of deps.get(t)) visit(parent);
        visiting.delete(t);
        order.push(t);
    };
    [...names].sort().forEach(visit);
    return order;
}

/** Row count per table on the local D1, in one query (D1 caps UNION ALL terms). */
async function localCounts(tables) {
    const sql = `SELECT ${tables.map((t, i) => `(SELECT COUNT(*) FROM ${quoteIdent(t)}) AS c${i}`).join(', ')}`;
    const r = wrangler(['d1', 'execute', 'api', '--local', '--json', '--command', sql], { capture: true });
    const row = JSON.parse(r.stdout)[0].results[0];
    return new Map(tables.map((t, i) => [t, Number(row[`c${i}`])]));
}

// ---- 1. Read production -------------------------------------------------------
const client = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN, intMode: 'bigint' });
const host = new URL(env.TURSO_DATABASE_URL).host;

const schema = (await client.execute(
    "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'libsql_%' ORDER BY name",
)).rows;
const tables = schema.filter((o) => o.type === 'table').map((o) => o.name);
if (!tables.length) fail(`${host} has no tables.`);

const prodCounts = new Map();
for (const t of tables) {
    prodCounts.set(t, Number((await client.execute(`SELECT COUNT(*) AS n FROM ${quoteIdent(t)}`)).rows[0].n));
}
const order = await fkOrder(client, tables);

console.log(`[pull-prod] production: ${host}`);
for (const t of order) {
    const note = SKIP_DATA.has(t) ? '  (schema only)' : '';
    console.log(`  ${t.padEnd(26)} ${String(prodCounts.get(t)).padStart(7)} rows${note}`);
}

mkdirSync(BACKUPS_DIR, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const dumpFile = join(BACKUPS_DIR, `turso-prod-${ts}.sql`);
const fd = openSync(dumpFile, 'w');
const out = (line) => writeSync(fd, line + '\n');

out(`-- Production dump of ${host} at ${new Date().toISOString()} (scripts/db-pull-prod.mjs)`);
out('PRAGMA defer_foreign_keys = true;');
for (const t of order) out(`${schema.find((o) => o.type === 'table' && o.name === t).sql};`);

let copied = 0;
for (const t of order) {
    if (SKIP_DATA.has(t)) continue;
    const cols = (await client.execute(`PRAGMA table_info(${quoteIdent(t)})`)).rows.map((c) => c.name);
    const colList = cols.map(quoteIdent).join(', ');
    let lastRowid = -1n;
    for (;;) {
        const page = await client.execute({
            sql: `SELECT rowid AS __rowid, ${colList} FROM ${quoteIdent(t)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE_ROWS}`,
            args: [lastRowid],
        });
        for (const row of page.rows) {
            out(`INSERT INTO ${quoteIdent(t)} (${colList}) VALUES (${cols.map((c) => literal(row[c])).join(', ')});`);
        }
        copied += page.rows.length;
        if (page.rows.length < PAGE_ROWS) break;
        lastRowid = BigInt(page.rows.at(-1).__rowid);
    }
}
// Indexes, triggers and views after the data.
for (const o of schema) if (o.type !== 'table') out(`${o.sql};`);
closeSync(fd);
client.close();
console.log(`\n[pull-prod] wrote ${dumpFile} (${copied} rows, ${(statSync(dumpFile).size / 1024).toFixed(0)} KB)`);

// ---- 2. Confirm ---------------------------------------------------------------
if (!YES) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('\nReplace your LOCAL database with this production copy? [y/N] ')).trim().toLowerCase();
    rl.close();
    if (answer !== 'y' && answer !== 'yes') {
        console.log(`Aborted. Local DB untouched; the dump is kept at ${dumpFile}.`);
        process.exit(0);
    }
}

// ---- 3. Back up local, wipe, load ---------------------------------------------
if (existsSync(LOCAL_D1_STATE)) {
    const localBackup = join(BACKUPS_DIR, `d1-local-${ts}.sql`);
    const r = wrangler(['d1', 'export', 'api', '--local', '--output', localBackup], { capture: true, allowFailure: true });
    console.log(r.status === 0 ? `[pull-prod] local backup: ${localBackup}` : '[pull-prod] local DB is empty or unreadable; no local backup taken.');
}

await wipeLocalD1();
console.log('[pull-prod] loading the dump into local D1...');
wrangler(['d1', 'execute', 'api', '--local', '--file', dumpFile], { capture: true });

// ---- 4. Migrations this branch has that production doesn't --------------------
console.log('[pull-prod] applying any newer local migrations...');
wrangler(['d1', 'migrations', 'apply', 'api', '--local']);

// ---- 5. Verify ------------------------------------------------------------------
const local = await localCounts(tables);
let mismatches = 0;
console.log(`\n${'table'.padEnd(26)}${'prod'.padStart(8)}${'local'.padStart(8)}`);
for (const t of order) {
    const expected = SKIP_DATA.has(t) ? 0 : prodCounts.get(t);
    const got = local.get(t);
    // Step 4 may add rows for migrations production doesn't have yet.
    const ok = t === 'd1_migrations' ? got >= expected : expected === got;
    if (!ok) mismatches++;
    console.log(`${t.padEnd(26)}${String(prodCounts.get(t)).padStart(8)}${String(got).padStart(8)}${SKIP_DATA.has(t) ? '  (schema only)' : ''}${ok ? '' : '  <-- mismatch'}`);
}
if (mismatches) fail(`${mismatches} table(s) differ. The dump is at ${dumpFile}.`);
console.log(`\n[pull-prod] done. Local D1 mirrors ${host} as of ${ts}. Start it with \`npm run dev\`.`);
