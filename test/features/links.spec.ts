import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";
import { githubIconStore, iconStoreConfig, IconStoreError } from "../../apps/modules/links/icon-store";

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
		expect(data).toEqual(expect.arrayContaining([{ name: "Dev", count: 1, color: null, pinned: false }, { name: "Reading", count: 1, color: null, pinned: false }]));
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

describe("Link icons", () => {
	const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
	const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
	let techId: number;
	let linkId: string;

	const upload = (id: string, headers: Record<string, string>, body: Uint8Array, type = "image/png") =>
		SELF.fetch(`${BASE}/links/${id}/icon`, { method: "PUT", headers: { Authorization: headers.Authorization!, "Content-Type": type }, body });

	beforeAll(async () => {
		const now = new Date().toISOString();
		const res = await env.DB.prepare(
			"INSERT INTO tech_stacks (name, description, url, logo_url, status, created_at, updated_at) VALUES ('Hono', '', 'https://hono.dev', 'https://pphat.me/assets/brands/stacks/hono.svg', 1, ?1, ?1) RETURNING id",
		).bind(now).first<{ id: number }>();
		techId = res!.id;
		linkId = (await json(await call("POST", "/links", aliceH, { url: "https://icons.test/" }))).id;
	});

	it("new links use the site's own icon", async () => {
		expect((await json(await call("GET", `/links/${linkId}`, aliceH))).icon).toEqual({ kind: "auto" });
	});

	it("picks a tech-stack logo, and validates the choice", async () => {
		const res = await call("PATCH", `/links/${linkId}`, aliceH, { icon: { kind: "tech", techId } });
		expect(res.status).toBe(200);
		expect((await json(res)).icon).toEqual({ kind: "tech", techId, name: "Hono", logoUrl: "https://pphat.me/assets/brands/stacks/hono.svg" });

		expect((await call("PATCH", `/links/${linkId}`, aliceH, { icon: { kind: "tech", techId: 999999 } })).status).toBe(422);
		expect((await call("PATCH", `/links/${linkId}`, aliceH, { icon: { kind: "upload" } })).status).toBe(422);
		expect((await call("PATCH", `/links/${linkId}`, aliceH, { icon: "tech:1" })).status).toBe(422);
	});

	it("accepts a tech icon on create", async () => {
		const res = await call("POST", "/links", aliceH, { url: "https://icons.test/created", icon: { kind: "tech", techId } });
		expect(res.status).toBe(201);
		expect((await json(res)).icon).toMatchObject({ kind: "tech", techId });
	});

	it("checks the upload before storing it: owner only, and 503 until GitHub storage is configured", async () => {
		expect((await upload(linkId, bobH, PNG)).status).toBe(404);
		const res = await upload(linkId, aliceH, PNG, "application/octet-stream");
		expect(res.status).toBe(503);
		expect((await json(await call("GET", `/links/${linkId}`, aliceH))).icon).toMatchObject({ kind: "tech" });
	});

	it("refuses SVG, unknown bytes and files over 64 KB", async () => {
		expect((await upload(linkId, aliceH, SVG, "image/svg+xml")).status).toBe(422);
		expect((await upload(linkId, aliceH, new Uint8Array([1, 2, 3, 4]))).status).toBe(422);
		const big = new Uint8Array(64 * 1024 + 1);
		big.set(PNG);
		expect((await upload(linkId, aliceH, big)).status).toBe(413);
	});

	it("returns an uploaded icon's URL, and switching away clears it", async () => {
		const url = "https://raw.githubusercontent.com/owner/assets/main/link-icons/abc.png";
		await env.DB.prepare("UPDATE links SET icon_kind = 'upload', icon_tech_id = NULL, icon_url = ?1 WHERE id = ?2").bind(url, linkId).run();
		expect((await json(await call("GET", `/links/${linkId}`, aliceH))).icon).toEqual({ kind: "upload", url });

		const res = await call("PATCH", `/links/${linkId}`, aliceH, { icon: { kind: "auto" } });
		expect((await json(res)).icon).toEqual({ kind: "auto" });
		const row = await env.DB.prepare("SELECT icon_url FROM links WHERE id = ?1").bind(linkId).first<{ icon_url: string | null }>();
		expect(row!.icon_url).toBeNull();
	});

});

describe("Folder colours", () => {
	const DAVE = { id: "links-dave", email: "dave@links.test" };
	let daveH: Record<string, string>;
	const cats = async (h: Record<string, string>) => (await json(await call("GET", "/links/categories", h))).data;

	beforeAll(async () => {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(DAVE.id, DAVE.email).run();
		daveH = await headersFor(DAVE);
		await call("POST", "/links", daveH, { url: "https://folder.test/a", category: "Reading" });
		await call("POST", "/links", daveH, { url: "https://folder.test/b", category: "Tools" });
	});

	it("defaults to no colour, then sets, changes and resets one", async () => {
		expect(await cats(daveH)).toEqual([
			{ name: "Reading", count: 1, color: null , pinned: false },
			{ name: "Tools", count: 1, color: null , pinned: false },
		]);
		const set = await call("PATCH", "/links/categories", daveH, { name: " Reading ", color: "violet" });
		expect(set.status).toBe(200);
		expect((await json(set)).data).toContainEqual({ name: "Reading", count: 1, color: "violet" , pinned: false });

		await call("PATCH", "/links/categories", daveH, { name: "Reading", color: "amber" });
		expect(await cats(daveH)).toContainEqual({ name: "Reading", count: 1, color: "amber" , pinned: false });

		await call("PATCH", "/links/categories", daveH, { name: "Reading", color: null });
		expect(await cats(daveH)).toContainEqual({ name: "Reading", count: 1, color: null , pinned: false });
	});

	it("only accepts palette colours, for categories I have", async () => {
		const patch = (body: unknown) => call("PATCH", "/links/categories", daveH, body);
		expect((await patch({ name: "Tools", color: "#ff0000" })).status).toBe(422);
		expect((await patch({ name: "Tools", color: "red; background:url(x)" })).status).toBe(422);
		expect((await patch({ name: "Tools" })).status).toBe(422);
		expect((await patch({ name: "", color: "red" })).status).toBe(422);
		expect((await patch({ name: "Nope", color: "red" })).status).toBe(404);
	});

	it("keeps colours per user", async () => {
		await call("PATCH", "/links/categories", daveH, { name: "Tools", color: "green" });
		expect((await call("PATCH", "/links/categories", aliceH, { name: "Tools", color: "red" })).status).toBe(404);
		expect(await cats(daveH)).toContainEqual({ name: "Tools", count: 1, color: "green" , pinned: false });
	});

	it("is not captured as a link id", async () => {
		expect((await call("PATCH", "/links/categories", bobH, { name: "x", color: "red" })).status).toBe(404);
	});
});

describe("Folder pins", () => {
	const ERIN = { id: "links-erin", email: "erin@links.test" };
	let erinH: Record<string, string>;
	const cats = async (h: Record<string, string>) => (await json(await call("GET", "/links/categories", h))).data;

	beforeAll(async () => {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(ERIN.id, ERIN.email).run();
		erinH = await headersFor(ERIN);
		await call("POST", "/links", erinH, { url: "https://pins.test/a", category: "Work" });
		await call("POST", "/links", erinH, { url: "https://pins.test/b", category: "Home" });
	});

	it("pins and unpins a folder, idempotently", async () => {
		const pin = await call("PATCH", "/links/categories", erinH, { name: " Work ", pinned: true });
		expect(pin.status).toBe(200);
		expect((await json(pin)).data).toContainEqual({ name: "Work", count: 1, color: null, pinned: true });
		expect((await call("PATCH", "/links/categories", erinH, { name: "Work", pinned: true })).status).toBe(200);
		expect(await cats(erinH)).toEqual([
			{ name: "Home", count: 1, color: null, pinned: false },
			{ name: "Work", count: 1, color: null, pinned: true },
		]);

		await call("PATCH", "/links/categories", erinH, { name: "Work", pinned: false });
		expect(await cats(erinH)).toContainEqual({ name: "Work", count: 1, color: null, pinned: false });
	});

	it("sets colour and pin together, independently of each other", async () => {
		await call("PATCH", "/links/categories", erinH, { name: "Home", color: "teal", pinned: true });
		expect(await cats(erinH)).toContainEqual({ name: "Home", count: 1, color: "teal", pinned: true });
		await call("PATCH", "/links/categories", erinH, { name: "Home", color: null });
		expect(await cats(erinH)).toContainEqual({ name: "Home", count: 1, color: null, pinned: true });
	});

	it("validates the pin and keeps pins per user", async () => {
		expect((await call("PATCH", "/links/categories", erinH, { name: "Work", pinned: "yes" })).status).toBe(422);
		expect((await call("PATCH", "/links/categories", erinH, { name: "Nope", pinned: true })).status).toBe(404);
		expect((await call("PATCH", "/links/categories", aliceH, { name: "Work", pinned: true })).status).toBe(404);
		expect((await cats(aliceH)).every((c: any) => c.pinned === false)).toBe(true);
	});
});

describe("GitHub icon store", () => {
	const config = { repo: "pphatdev/assets", branch: "main", token: "test-token" };
	const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const fake = (...statuses: number[]) => {
		const calls: { url: string; init: RequestInit }[] = [];
		const fetcher = (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return new Response("{}", { status: statuses[calls.length - 1] ?? 500 });
		}) as unknown as typeof fetch;
		return { calls, fetcher };
	};

	it("commits the image at a content-addressed path and returns its raw URL", async () => {
		const { calls, fetcher } = fake(201);
		const url = await githubIconStore(config, fetcher).put(PNG, "image/png");
		expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/pphatdev\/assets\/main\/link-icons\/[0-9a-f]{64}\.png$/);
		expect(calls).toHaveLength(1);
		expect(calls[0]!.url).toBe(`https://api.github.com/repos/pphatdev/assets/contents/${url.split("/main/")[1]}`);
		expect(calls[0]!.init.method).toBe("PUT");
		const headers = calls[0]!.init.headers as Record<string, string>;
		expect(headers.Authorization).toBe("Bearer test-token");
		expect(headers["User-Agent"]).toBe("api.pphat.me");
		const body = JSON.parse(String(calls[0]!.init.body));
		expect(body).toMatchObject({ branch: "main", content: btoa(String.fromCharCode(...PNG)) });
	});

	it("treats an existing file as success (same content, same path)", async () => {
		const { calls, fetcher } = fake(422, 200);
		await expect(githubIconStore(config, fetcher).put(PNG, "image/png")).resolves.toContain("/link-icons/");
		expect(calls[1]!.init.method).toBe("GET");
	});

	it.each([[422, 404], [500], [401]])("fails on GitHub status %s", async (...statuses) => {
		const { fetcher } = fake(...statuses);
		await expect(githubIconStore(config, fetcher).put(PNG, "image/png")).rejects.toBeInstanceOf(IconStoreError);
	});

	it("needs a valid repo and a token", () => {
		const env = (over: Record<string, string | undefined>) => ({ GITHUB_ASSETS_REPO: "pphatdev/assets", GITHUB_ASSETS_BRANCH: "", GITHUB_ASSETS_TOKEN: "t", ...over }) as unknown as Env;
		expect(iconStoreConfig(env({}))).toEqual({ repo: "pphatdev/assets", branch: "main", token: "t" });
		expect(iconStoreConfig(env({ GITHUB_ASSETS_TOKEN: "" }))).toBeNull();
		expect(iconStoreConfig(env({ GITHUB_ASSETS_REPO: "" }))).toBeNull();
		expect(iconStoreConfig(env({ GITHUB_ASSETS_REPO: "../etc/passwd" }))).toBeNull();
		expect(iconStoreConfig(env({ GITHUB_ASSETS_REPO: "a/b?x=1" }))).toBeNull();
	});
});
