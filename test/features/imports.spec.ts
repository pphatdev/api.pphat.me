import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";
import { IMPORT_MAX, importTime, parseImportBody } from "../../apps/modules/imports/imports.interface";

const SELF = exports.default;
const BASE = "http://example.com/v1/api";

const ERIN = { id: "import-erin", email: "erin@import.test" };
const FRANK = { id: "import-frank", email: "frank@import.test" };
const GRACE = { id: "import-grace", email: "grace@import.test" };

let erinH: Record<string, string>;
let frankH: Record<string, string>;
let graceH: Record<string, string>;

async function headersFor(user: { id: string; email: string }): Promise<Record<string, string>> {
	const token = await createJwt({ sub: user.id, provider: "email", email: user.email, name: user.id, role: "user" }, env.JWT_SECRET);
	return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
	SELF.fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

const json = async (res: Response) => (await res.json()) as any;

beforeAll(async () => {
	await seedDatabase(env.DB);
	for (const u of [ERIN, FRANK, GRACE]) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(u.id, u.email).run();
	}
	[erinH, frankH, graceH] = await Promise.all([headersFor(ERIN), headersFor(FRANK), headersFor(GRACE)]);
});

describe("Import", () => {
	it("requires sign-in", async () => {
		expect((await SELF.fetch(`${BASE}/import`, { method: "POST", body: "{}" })).status).toBe(401);
	});

	it("imports notes, tasks, links and folder colours, keeping their timestamps", async () => {
		const res = await call("POST", "/import", erinH, {
			notes: [
				{ title: "Guest note", content: "Body #idea", pinned: true, createdAt: "2026-11-01T08:00:00.000Z", updatedAt: "2026-11-02T08:00:00.000Z" },
				{ title: "", content: "Only content" },
			],
			tasks: [
				{ title: "Planned", dueDate: "2026-12-05", done: false, createdAt: "2026-12-01T00:00:00.000Z" },
				{ title: "Finished", dueDate: null, done: true, doneAt: "2026-12-02T10:00:00.000Z" },
			],
			links: [
				{ url: "https://hono.dev/docs", title: "Hono", category: "Dev", pinned: true, createdAt: "2026-10-01T00:00:00.000Z" },
				{ url: "https://hono.dev/docs", title: "Hono again", category: "Dev" },
				{ url: "https://vitest.dev", category: "Testing" },
			],
			folderColors: [
				{ name: "Dev", color: "violet" },
				{ name: "No such folder", color: "red" },
			],
		});
		expect(res.status).toBe(201);
		expect(await json(res)).toEqual({ imported: { notes: 2, tasks: 2, links: 2, folderColors: 1 }, skipped: { links: 1 } });

		const notes = (await json(await call("GET", "/notes", erinH))).data;
		expect(notes[0]).toMatchObject({ title: "Guest note", pinned: true, createdAt: "2026-11-01T08:00:00.000Z", updatedAt: "2026-11-02T08:00:00.000Z" });
		expect(notes).toHaveLength(2);

		const tasks = (await json(await call("GET", "/tasks", erinH))).data;
		expect(tasks.find((t: any) => t.title === "Planned")).toMatchObject({ dueDate: "2026-12-05", done: false, createdAt: "2026-12-01T00:00:00.000Z" });
		expect(tasks.find((t: any) => t.title === "Finished")).toMatchObject({ dueDate: null, done: true, doneAt: "2026-12-02T10:00:00.000Z" });

		const links = (await json(await call("GET", "/links", erinH))).data;
		expect(links.find((l: any) => l.url === "https://hono.dev/docs")).toMatchObject({ title: "Hono", pinned: true, createdAt: "2026-10-01T00:00:00.000Z" });

		const categories = (await json(await call("GET", "/links/categories", erinH))).data;
		expect(categories).toEqual(
			expect.arrayContaining([
				{ name: "Dev", count: 1, color: "violet", pinned: false },
				{ name: "Testing", count: 1, color: null, pinned: false },
			]),
		);
	});

	it("skips links I already saved and never overrides a folder colour I chose", async () => {
		expect((await call("POST", "/links", frankH, { url: "https://example.com/kept", title: "Mine", category: "Work" })).status).toBe(201);
		expect((await call("PATCH", "/links/categories", frankH, { name: "Work", color: "green" })).status).toBe(200);

		const res = await call("POST", "/import", frankH, {
			links: [{ url: "https://example.com/kept", title: "Guest copy", category: "Work" }],
			folderColors: [{ name: "Work", color: "red" }],
		});
		expect(await json(res)).toEqual({ imported: { notes: 0, tasks: 0, links: 0, folderColors: 0 }, skipped: { links: 1 } });

		const links = (await json(await call("GET", "/links", frankH))).data;
		expect(links).toHaveLength(1);
		expect(links[0].title).toBe("Mine");
		expect((await json(await call("GET", "/links/categories", frankH))).data).toEqual([{ name: "Work", count: 1, color: "green", pinned: false }]);
	});

	it("rejects the whole request when one item is invalid (nothing is imported)", async () => {
		const res = await call("POST", "/import", graceH, {
			notes: [{ title: "Valid" }],
			links: [{ url: "javascript:alert(1)" }],
		});
		expect(res.status).toBe(422);
		expect((await json(res)).error).toContain("links[0].url");
		expect((await json(await call("GET", "/notes", graceH))).pagination.total).toBe(0);
	});

	it.each([
		[{}, "Nothing to import"],
		[{ notes: "nope" }, "notes must be an array"],
		[{ notes: [{ title: "", content: "  " }] }, "notes[0] needs a title or content"],
		[{ notes: [{ title: "x".repeat(201) }] }, "notes[0].title"],
		[{ tasks: [{ title: "" }] }, "tasks[0].title"],
		[{ tasks: [{ title: "t", dueDate: "2026-02-30" }] }, "tasks[0].dueDate"],
		[{ tasks: [{ title: "t", done: "yes" }] }, "tasks[0].done"],
		[{ links: [{ url: "https://a.test", category: "c".repeat(41) }] }, "links[0].category"],
		[{ folderColors: [{ name: "Dev", color: "#ff0000" }] }, "folderColors[0].color"],
		[{ tasks: Array.from({ length: IMPORT_MAX.tasks + 1 }, () => ({ title: "t" })) }, "at most 500"],
	])("refuses %j", async (body, message) => {
		const res = await call("POST", "/import", graceH, body);
		expect(res.status).toBe(422);
		expect((await json(res)).error).toContain(message);
	});

	it("rejects a body that isn't a JSON object", async () => {
		expect((await call("POST", "/import", graceH, [1, 2])).status).toBe(400);
	});
});

describe("importTime", () => {
	const now = Date.parse("2026-12-05T00:00:00.000Z");
	const fallback = "2026-12-05T00:00:00.000Z";

	it("normalises a valid timestamp", () => {
		expect(importTime("2026-11-01T08:00:00Z", fallback, now)).toBe("2026-11-01T08:00:00.000Z");
	});

	it.each([undefined, 42, "garbage", "1999-12-31T23:59:59Z", "2026-12-07T00:00:00Z"])("falls back for %j", (value) => {
		expect(importTime(value, fallback, now)).toBe(fallback);
	});

	it("dates a done task's completion when doneAt is missing", () => {
		const dto = parseImportBody({ tasks: [{ title: "t", done: true, updatedAt: "2026-12-01T00:00:00Z" }] }, now);
		expect(dto.tasks[0]!.doneAt).toBe("2026-12-01T00:00:00.000Z");
	});
});
