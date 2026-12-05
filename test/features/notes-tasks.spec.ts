import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";

const SELF = exports.default;
const BASE = "http://example.com/v1/api";

const ALICE = { id: "notes-alice", email: "alice@notes.test" };
const BOB = { id: "notes-bob", email: "bob@notes.test" };

let aliceH: Record<string, string>;
let bobH: Record<string, string>;

async function headersFor(user: { id: string; email: string }, role = "user"): Promise<Record<string, string>> {
	const token = await createJwt({ sub: user.id, provider: "email", email: user.email, name: user.id, role }, env.JWT_SECRET);
	return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
	SELF.fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

const json = async (res: Response) => (await res.json()) as any;

beforeAll(async () => {
	await seedDatabase(env.DB);
	for (const u of [ALICE, BOB]) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(u.id, u.email).run();
	}
	[aliceH, bobH] = await Promise.all([headersFor(ALICE), headersFor(BOB)]);
});

describe("Notes", () => {
	it("requires sign-in", async () => {
		expect((await SELF.fetch(`${BASE}/notes`)).status).toBe(401);
		expect((await call("POST", "/notes", { "Content-Type": "application/json" }, { title: "x" })).status).toBe(401);
	});

	it("creates, reads, updates and deletes my note", async () => {
		const created = await call("POST", "/notes", aliceH, { title: "  Standup  ", content: "- shipped notes" });
		expect(created.status).toBe(201);
		const note = await json(created);
		expect(note).toMatchObject({ title: "Standup", content: "- shipped notes", pinned: false });
		expect(note.id).toMatch(/^[0-9a-f-]{36}$/);

		expect(await json(await call("GET", `/notes/${note.id}`, aliceH))).toMatchObject({ id: note.id });

		const updated = await json(await call("PATCH", `/notes/${note.id}`, aliceH, { pinned: true, content: "edited" }));
		expect(updated).toMatchObject({ title: "Standup", content: "edited", pinned: true });
		expect(updated.updatedAt >= note.updatedAt).toBe(true);

		expect((await call("DELETE", `/notes/${note.id}`, aliceH)).status).toBe(204);
		expect((await call("GET", `/notes/${note.id}`, aliceH)).status).toBe(404);
	});

	it("lists pinned first and supports search", async () => {
		await call("POST", "/notes", aliceH, { title: "Groceries", content: "rice, eggs" });
		await call("POST", "/notes", aliceH, { title: "Pinned idea", content: "keyboard shortcuts", pinned: true });

		const list = await json(await call("GET", "/notes", aliceH));
		expect(list.data[0].title).toBe("Pinned idea");
		expect(list.pagination).toMatchObject({ page: 1, limit: 10 });

		const found = await json(await call("GET", "/notes?search=eggs", aliceH));
		expect(found.data.map((n: any) => n.title)).toEqual(["Groceries"]);

		const pinned = await json(await call("GET", "/notes?pinned=true", aliceH));
		expect(pinned.data.every((n: any) => n.pinned)).toBe(true);
	});

	it("never exposes another user's notes", async () => {
		const note = await json(await call("POST", "/notes", aliceH, { title: "Private" }));
		expect((await call("GET", `/notes/${note.id}`, bobH)).status).toBe(404);
		expect((await call("PATCH", `/notes/${note.id}`, bobH, { title: "hijack" })).status).toBe(404);
		expect((await call("DELETE", `/notes/${note.id}`, bobH)).status).toBe(404);
		expect((await json(await call("GET", "/notes", bobH))).data).toEqual([]);

		// Admins are not special here: notes are personal.
		const adminH = await headersFor({ id: "admin-user-id", email: "admin@example.com" }, "admin");
		expect((await call("GET", `/notes/${note.id}`, adminH)).status).toBe(404);

		expect((await json(await call("GET", `/notes/${note.id}`, aliceH))).title).toBe("Private");
	});

	it.each([
		[{}, "empty note"],
		[{ title: "   ", content: "" }, "blank note"],
		[{ title: 1 }, "non-string title"],
		[{ title: "x".repeat(201) }, "title too long"],
		[{ content: "x".repeat(50_001) }, "content too long"],
		[{ title: "ok", pinned: "yes" }, "non-boolean pinned"],
	])("rejects %j (%s) with 422", async (body) => {
		expect((await call("POST", "/notes", aliceH, body)).status).toBe(422);
	});

	it("rejects a non-object body with 400", async () => {
		expect((await call("POST", "/notes", aliceH, ["x"])).status).toBe(400);
	});
});

describe("Tasks", () => {
	it("requires sign-in", async () => {
		expect((await SELF.fetch(`${BASE}/tasks`)).status).toBe(401);
	});

	it("creates a task and toggles it done and back", async () => {
		const created = await call("POST", "/tasks", aliceH, { title: " Write tests ", due_date: "2026-12-05" });
		expect(created.status).toBe(201);
		const task = await json(created);
		expect(task).toMatchObject({ title: "Write tests", dueDate: "2026-12-05", done: false, doneAt: null });

		const done = await json(await call("PATCH", `/tasks/${task.id}`, aliceH, { done: true }));
		expect(done.done).toBe(true);
		expect(done.doneAt).toBeTruthy();

		// Re-saving as done keeps the original completion time.
		const again = await json(await call("PATCH", `/tasks/${task.id}`, aliceH, { done: true }));
		expect(again.doneAt).toBe(done.doneAt);

		const undone = await json(await call("PATCH", `/tasks/${task.id}`, aliceH, { done: false }));
		expect(undone).toMatchObject({ done: false, doneAt: null });

		expect((await call("DELETE", `/tasks/${task.id}`, aliceH)).status).toBe(204);
		expect((await call("GET", `/tasks/${task.id}`, aliceH)).status).toBe(404);
	});

	it("day view returns that day's tasks plus open tasks carried over", async () => {
		const mk = async (title: string, dueDate: string | null, done = false) =>
			json(await call("POST", "/tasks", bobH, { title, dueDate, done }));
		await mk("yesterday open", "2026-11-01");
		await mk("yesterday done", "2026-11-01", true);
		await mk("today", "2026-11-02");
		await mk("tomorrow", "2026-11-03");
		await mk("someday", null);

		const day = (await json(await call("GET", "/tasks?date=2026-11-02", bobH))).data;
		expect(day.map((t: any) => t.title)).toEqual(["yesterday open", "today"]);
		expect(day.find((t: any) => t.title === "yesterday open").overdue).toBe(true);
		expect(day.find((t: any) => t.title === "today").overdue).toBe(false);

		const inbox = (await json(await call("GET", "/tasks?inbox=true", bobH))).data;
		expect(inbox.map((t: any) => t.title)).toEqual(["someday"]);

		const done = (await json(await call("GET", "/tasks?status=done", bobH))).data;
		expect(done.map((t: any) => t.title)).toEqual(["yesterday done"]);

		// Bob's tasks never show up for Alice.
		const alice = (await json(await call("GET", "/tasks?date=2026-11-02", aliceH))).data;
		expect(alice.some((t: any) => t.title === "today")).toBe(false);
	});

	it("can move a task to the inbox and back", async () => {
		const task = await json(await call("POST", "/tasks", aliceH, { title: "Move me", dueDate: "2026-12-01" }));
		expect((await json(await call("PATCH", `/tasks/${task.id}`, aliceH, { dueDate: null }))).dueDate).toBeNull();
		expect((await json(await call("PATCH", `/tasks/${task.id}`, aliceH, { dueDate: "2026-12-02" }))).dueDate).toBe("2026-12-02");
	});

	it("never lets another user change my task", async () => {
		const task = await json(await call("POST", "/tasks", aliceH, { title: "Mine" }));
		expect((await call("PATCH", `/tasks/${task.id}`, bobH, { done: true })).status).toBe(404);
		expect((await call("DELETE", `/tasks/${task.id}`, bobH)).status).toBe(404);
		expect((await json(await call("GET", `/tasks/${task.id}`, aliceH))).done).toBe(false);
	});

	it.each([
		[{}, "missing title"],
		[{ title: "  " }, "blank title"],
		[{ title: "x".repeat(501) }, "title too long"],
		[{ title: "ok", dueDate: "2026-02-30" }, "impossible date"],
		[{ title: "ok", dueDate: "tomorrow" }, "non-ISO date"],
		[{ title: "ok", done: 1 }, "non-boolean done"],
	])("rejects %j (%s) with 422", async (body) => {
		expect((await call("POST", "/tasks", aliceH, body)).status).toBe(422);
	});

	it.each(["date=2026-13-01", "status=pending"])("rejects list query %s with 422", async (query) => {
		expect((await call("GET", `/tasks?${query}`, aliceH)).status).toBe(422);
	});
});
