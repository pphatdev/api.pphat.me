import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";

const SELF = exports.default;
const BASE = "http://example.com/v1/api";

const ALICE = { id: "links-alice", email: "alice@links.test" };
const BOB = { id: "links-bob", email: "bob@links.test" };
const CAROL = { id: "links-carol", email: "carol@links.test" };

let aliceH: Record<string, string>;
let bobH: Record<string, string>;
let carolH: Record<string, string>;

async function headersFor(user: { id: string; email: string }, role = "user"): Promise<Record<string, string>> {
	const token = await createJwt({ sub: user.id, provider: "email", email: user.email, name: user.id, role }, env.JWT_SECRET);
	return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
	SELF.fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

const json = async (res: Response) => (await res.json()) as any;

beforeAll(async () => {
	await seedDatabase(env.DB);
	for (const u of [ALICE, BOB, CAROL]) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(u.id, u.email).run();
	}
	[aliceH, bobH, carolH] = await Promise.all([headersFor(ALICE), headersFor(BOB), headersFor(CAROL)]);
});

describe("Links", () => {
	it("lists pinned first, then newest added; editing does not reorder", async () => {
		const insert = env.DB.prepare(
			"INSERT INTO links (id, user_id, url, title, category, pinned, created_at, updated_at) VALUES (?1, ?2, ?3, ?1, '', 0, ?4, ?4)",
		);
		await env.DB.batch([
			insert.bind("order-old", CAROL.id, "https://old.test/", "2026-01-01T00:00:00.000Z"),
			insert.bind("order-mid", CAROL.id, "https://mid.test/", "2026-02-01T00:00:00.000Z"),
			insert.bind("order-new", CAROL.id, "https://new.test/", "2026-03-01T00:00:00.000Z"),
		]);
		const titles = async () => (await json(await call("GET", "/links", carolH))).data.map((l: any) => l.id);

		expect(await titles()).toEqual(["order-new", "order-mid", "order-old"]);
		expect((await call("PATCH", "/links/order-old", carolH, { title: "edited" })).status).toBe(200);
		expect(await titles()).toEqual(["order-new", "order-mid", "order-old"]);
		expect((await call("PATCH", "/links/order-mid", carolH, { pinned: true })).status).toBe(200);
		expect(await titles()).toEqual(["order-mid", "order-new", "order-old"]);
	});

	it("requires sign-in", async () => {
		expect((await SELF.fetch(`${BASE}/links`)).status).toBe(401);
		expect((await SELF.fetch(`${BASE}/links/categories`)).status).toBe(401);
	});

	it("saves, reads, updates and deletes my link", async () => {
		const created = await call("POST", "/links", aliceH, { url: "  https://hono.dev/docs ", title: " Hono docs ", category: " Dev " });
		expect(created.status).toBe(201);
		const link = await json(created);
		expect(link).toMatchObject({ url: "https://hono.dev/docs", title: "Hono docs", category: "Dev", pinned: false });

		expect(await json(await call("GET", `/links/${link.id}`, aliceH))).toMatchObject({ id: link.id });

		const updated = await json(await call("PATCH", `/links/${link.id}`, aliceH, { pinned: true, category: "" }));
		expect(updated).toMatchObject({ pinned: true, category: "", title: "Hono docs" });

		expect((await call("DELETE", `/links/${link.id}`, aliceH)).status).toBe(204);
		expect((await call("GET", `/links/${link.id}`, aliceH)).status).toBe(404);
	});

	it("refuses a URL I already saved (409), but another user may save it", async () => {
		expect((await call("POST", "/links", aliceH, { url: "https://example.com/dup" })).status).toBe(201);
		expect((await call("POST", "/links", aliceH, { url: "https://example.com/dup" })).status).toBe(409);
		expect((await call("POST", "/links", bobH, { url: "https://example.com/dup" })).status).toBe(201);
	});

	it("lists pinned first and filters by search, category and pinned", async () => {
		await call("POST", "/links", aliceH, { url: "https://developers.cloudflare.com/d1/", title: "D1 docs", category: "Dev" });
		await call("POST", "/links", aliceH, { url: "https://news.ycombinator.com/", title: "HN", category: "Reading", pinned: true });

		const all = await json(await call("GET", "/links", aliceH));
		expect(all.data[0].title).toBe("HN");

		const search = await json(await call("GET", "/links?search=cloudflare", aliceH));
		expect(search.data.map((l: any) => l.title)).toEqual(["D1 docs"]);

		const dev = await json(await call("GET", "/links?category=Dev", aliceH));
		expect(dev.data.every((l: any) => l.category === "Dev")).toBe(true);

		const pinned = await json(await call("GET", "/links?pinned=true", aliceH));
		expect(pinned.data.map((l: any) => l.title)).toEqual(["HN"]);
	});

	it("lists my categories with counts", async () => {
		const { data } = await json(await call("GET", "/links/categories", aliceH));
		expect(data).toEqual(expect.arrayContaining([{ name: "Dev", count: 1 }, { name: "Reading", count: 1 }]));
		expect(data.some((c: any) => c.name === "")).toBe(false);
	});

	it("never exposes another user's links", async () => {
		const link = await json(await call("POST", "/links", aliceH, { url: "https://private.example/secret" }));
		expect((await call("GET", `/links/${link.id}`, bobH)).status).toBe(404);
		expect((await call("PATCH", `/links/${link.id}`, bobH, { title: "hijack" })).status).toBe(404);
		expect((await call("DELETE", `/links/${link.id}`, bobH)).status).toBe(404);
		expect((await json(await call("GET", "/links?search=private", bobH))).data).toEqual([]);

		const adminH = await headersFor({ id: "admin-user-id", email: "admin@example.com" }, "admin");
		expect((await call("GET", `/links/${link.id}`, adminH)).status).toBe(404);
	});

	it.each([
		[{}, "missing url"],
		[{ url: "not a url" }, "not a URL"],
		[{ url: "javascript:alert(1)" }, "javascript scheme"],
		[{ url: "data:text/html,hi" }, "data scheme"],
		[{ url: "ftp://example.com/file" }, "non-http scheme"],
		[{ url: "https://user:pass@example.com/" }, "embedded credentials"],
		[{ url: `https://example.com/${"x".repeat(2050)}` }, "too long"],
		[{ url: "https://example.com/a", title: "x".repeat(201) }, "title too long"],
		[{ url: "https://example.com/b", category: "x".repeat(41) }, "category too long"],
		[{ url: "https://example.com/c", pinned: "yes" }, "non-boolean pinned"],
	])("rejects %j (%s) with 422", async (body) => {
		expect((await call("POST", "/links", aliceH, body)).status).toBe(422);
	});

	it("rejects changing a link to an unsafe URL", async () => {
		const link = await json(await call("POST", "/links", aliceH, { url: "https://example.com/safe" }));
		expect((await call("PATCH", `/links/${link.id}`, aliceH, { url: "javascript:alert(1)" })).status).toBe(422);
	});
});
