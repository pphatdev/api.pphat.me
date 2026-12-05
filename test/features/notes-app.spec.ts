import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";

const SELF = exports.default;
const URL_STATS = "http://example.com/v1/api/notes-app/stats";

const ADMIN = { id: "na-admin", email: "admin@notes-app.test" };
const DANA = { id: "na-dana", email: "dana@notes-app.test" };
const EVAN = { id: "na-evan", email: "evan@notes-app.test" };
const IDLE = { id: "na-idle", email: "idle@notes-app.test" };

async function headersFor(user: { id: string; email: string }, role = "user"): Promise<Record<string, string>> {
	const token = await createJwt({ sub: user.id, provider: "email", email: user.email, name: user.id, role }, env.JWT_SECRET);
	return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const SECRET = "secret-note-body-should-never-leak";

beforeAll(async () => {
	await seedDatabase(env.DB);
	for (const u of [ADMIN, DANA, EVAN, IDLE]) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(u.id, u.email).run();
	}
	const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 0, min)).toISOString();
	await env.DB.batch([
		env.DB.prepare("INSERT INTO notes (id, user_id, title, content, pinned, created_at, updated_at) VALUES ('na-n1', ?1, 'Private title', ?2, 0, ?3, ?3)").bind(DANA.id, SECRET, t(1)),
		env.DB.prepare("INSERT INTO notes (id, user_id, title, content, pinned, created_at, updated_at) VALUES ('na-n2', ?1, '', 'x', 0, ?2, ?2)").bind(DANA.id, t(2)),
		env.DB.prepare("INSERT INTO tasks (id, user_id, title, due_date, done, done_at, created_at, updated_at) VALUES ('na-t1', ?1, 'Open', NULL, 0, NULL, ?2, ?2)").bind(DANA.id, t(3)),
		env.DB.prepare("INSERT INTO tasks (id, user_id, title, due_date, done, done_at, created_at, updated_at) VALUES ('na-t2', ?1, 'Done', NULL, 1, ?2, ?2, ?2)").bind(DANA.id, t(4)),
		env.DB.prepare("INSERT INTO links (id, user_id, url, title, category, pinned, created_at, updated_at) VALUES ('na-l1', ?1, 'https://private.example/a', 'A', 'Work', 0, ?2, ?2)").bind(EVAN.id, t(10)),
		env.DB.prepare("INSERT INTO links (id, user_id, url, title, category, pinned, created_at, updated_at) VALUES ('na-l2', ?1, 'https://private.example/b', 'B', 'Work', 0, ?2, ?2)").bind(EVAN.id, t(11)),
	]);
});

describe("Notes app stats (admin)", () => {
	it("needs a signed-in admin", async () => {
		expect((await SELF.fetch(URL_STATS)).status).toBe(401);
		expect((await SELF.fetch(URL_STATS, { headers: await headersFor(DANA) })).status).toBe(403);
	});

	it("counts per user, most recently active first, and skips users with nothing", async () => {
		const res = await SELF.fetch(URL_STATS, { headers: await headersFor(ADMIN, "admin") });
		expect(res.status).toBe(200);
		const { users, totals } = (await res.json()) as any;

		const mine = users.filter((u: any) => u.id.startsWith("na-"));
		expect(mine).toEqual([
			{ id: EVAN.id, name: EVAN.id, email: EVAN.email, provider: "email", notes: 0, tasks: 0, openTasks: 0, links: 2, lastActiveAt: "2026-12-01T00:11:00.000Z" },
			{ id: DANA.id, name: DANA.id, email: DANA.email, provider: "email", notes: 2, tasks: 2, openTasks: 1, links: 0, lastActiveAt: "2026-12-01T00:04:00.000Z" },
		]);
		expect(users.some((u: any) => u.id === IDLE.id)).toBe(false);

		expect(totals.notes).toBeGreaterThanOrEqual(2);
		expect(totals.tasks).toBeGreaterThanOrEqual(2);
		expect(totals.openTasks).toBeGreaterThanOrEqual(1);
		expect(totals.links).toBeGreaterThanOrEqual(2);
		expect(totals.folders).toBeGreaterThanOrEqual(1);
		expect(totals.activeUsers).toBeGreaterThanOrEqual(2);
	});

	it("never returns note, task or link content", async () => {
		const res = await SELF.fetch(URL_STATS, { headers: await headersFor(ADMIN, "admin") });
		const body = await res.text();
		for (const leak of [SECRET, "Private title", "private.example", "Work", "Open", "Done"]) expect(body).not.toContain(leak);
	});
});
