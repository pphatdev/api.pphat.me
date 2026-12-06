import { env, exports } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { createJwt } from "../../apps/modules/auth/auth.service";
import { CloudflareError, DUPLICATE_HOSTNAME, HOSTNAME_NOT_FOUND, cloudflareSaas, saasConfig, type SaasClient } from "../../apps/modules/notes-domain/cloudflare-saas";
import { NotesDomainController } from "../../apps/modules/notes-domain/notes-domain.controller";
import { domainState, normalizeHostname, type CustomHostnameState } from "../../apps/modules/notes-domain/notes-domain.interface";

const SELF = exports.default;
const URL_DOMAIN = "http://example.com/v1/api/notes-domain";

const ALICE = { id: "domain-alice", email: "alice@domain.test" };
const BOB = { id: "domain-bob", email: "bob@domain.test" };

const ZONE = "0123456789abcdef0123456789abcdef";
/** Test env with custom domains set up. */
const ON = { ...env, NOTES_DOMAIN_ZONE_ID: ZONE, NOTES_DOMAIN_CF_TOKEN: "cf-token", NOTES_DOMAIN_TARGET: "custom.notes.pphat.me" } as Env;

async function headersFor(user: { id: string; email: string }): Promise<Record<string, string>> {
	const token = await createJwt({ sub: user.id, provider: "email", email: user.email, name: user.id, role: "user" }, env.JWT_SECRET);
	return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

const put = (hostname: unknown) =>
	new Request(URL_DOMAIN, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostname }) });
const json = async (res: Response) => (await res.json()) as any;

const pending = (id: string): CustomHostnameState => ({
	id,
	hostnameStatus: "pending",
	sslStatus: "pending_validation",
	ownership: { name: `_cf-custom-hostname.x`, value: "token-123" },
	errors: ["custom hostname does not CNAME to this zone."],
});

/** Records calls; `fail` makes one method throw. */
function fakeSaas(over: Partial<SaasClient> = {}) {
	const calls: string[] = [];
	let n = 0;
	const client: SaasClient = {
		createHostname: async (h) => (calls.push(`createHostname ${h}`), pending(`ch-${++n}`)),
		getHostname: async (id) => (calls.push(`getHostname ${id}`), { ...pending(id), hostnameStatus: "active", sslStatus: "active", errors: [] }),
		revalidateHostname: async (id) => (calls.push(`revalidateHostname ${id}`), { ...pending(id), hostnameStatus: "active", sslStatus: "active", errors: [] }),
		deleteHostname: async (id) => void calls.push(`deleteHostname ${id}`),
		createRoute: async (h) => (calls.push(`createRoute ${h}`), `route-${n}`),
		deleteRoute: async (id) => void calls.push(`deleteRoute ${id}`),
		...over,
	};
	return { calls, factory: () => client };
}

beforeAll(async () => {
	await seedDatabase(env.DB);
	for (const u of [ALICE, BOB]) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO users (id, provider, provider_id, email, name, role, email_verified) VALUES (?1, 'email', ?2, ?2, ?1, 'user', 1)",
		).bind(u.id, u.email).run();
	}
});

beforeEach(async () => {
	await env.DB.prepare("DELETE FROM notes_domains WHERE user_id IN (?1, ?2)").bind(ALICE.id, BOB.id).run();
});

describe("normalizeHostname", () => {
	it("accepts a domain the user owns, normalised", () => {
		expect(normalizeHostname(" Notes.Example.COM. ")).toBe("notes.example.com");
		expect(normalizeHostname("example.co.uk")).toBe("example.co.uk");
		expect(normalizeHostname("xn--bcher-kva.example")).toBeNull(); // reserved TLD
		expect(normalizeHostname("notes.xn--p1ai")).toBe("notes.xn--p1ai");
	});

	it("rejects URLs, IPs, single labels, bad labels and our own domains", () => {
		for (const bad of [
			"https://notes.example.com",
			"notes.example.com/path",
			"notes.example.com:8443",
			"127.0.0.1",
			"localhost",
			"example",
			"-bad.example.com",
			"bad-.example.com",
			"a..example.com",
			"pphat.me",
			"notes.pphat.me",
			"evil.notes.pphat.me",
			"x.workers.dev",
			`${"a".repeat(64)}.example.com`,
			42,
			null,
		]) {
			expect(normalizeHostname(bad), String(bad)).toBeNull();
		}
	});
});

describe("domainState", () => {
	it("is active only when the hostname and certificate are", () => {
		expect(domainState("active", "active")).toBe("active");
		expect(domainState("active", "pending_validation")).toBe("pending");
		expect(domainState("pending", "initializing")).toBe("pending");
		expect(domainState("blocked", "active")).toBe("failed");
		expect(domainState("pending", "validation_timed_out")).toBe("failed");
	});
});

describe("saasConfig", () => {
	it("is null until the zone, token and target are set", () => {
		expect(saasConfig(env)).toBeNull();
		expect(saasConfig({ ...ON, NOTES_DOMAIN_CF_TOKEN: "" } as Env)).toBeNull();
		expect(saasConfig({ ...ON, NOTES_DOMAIN_ZONE_ID: "not-a-zone" } as Env)).toBeNull();
		expect(saasConfig(ON)).toEqual({ zoneId: ZONE, token: "cf-token", target: "custom.notes.pphat.me", worker: "notes-pphat-me" });
	});
});

describe("cloudflareSaas client", () => {
	const config = saasConfig(ON)!;

	it("creates the custom hostname with HTTP validation and reads its state", async () => {
		const seen: { url: string; init: RequestInit }[] = [];
		const fetcher = (async (url: string, init: RequestInit) => {
			seen.push({ url, init });
			return Response.json({
				success: true,
				result: {
					id: "ch-1",
					status: "pending",
					ssl: { status: "pending_validation", validation_errors: [{ message: "waiting" }] },
					ownership_verification: { type: "txt", name: "_cf-custom-hostname.notes.example.com", value: "abc" },
					verification_errors: ["custom hostname does not CNAME to this zone."],
				},
			});
		}) as unknown as typeof fetch;

		const state = await cloudflareSaas(config, fetcher).createHostname("notes.example.com");

		expect(seen[0].url).toBe(`https://api.cloudflare.com/client/v4/zones/${ZONE}/custom_hostnames`);
		expect(seen[0].init.method).toBe("POST");
		expect(new Headers(seen[0].init.headers).get("Authorization")).toBe("Bearer cf-token");
		expect(JSON.parse(String(seen[0].init.body))).toEqual({ hostname: "notes.example.com", ssl: { method: "http", type: "dv" } });
		expect(state).toEqual({
			id: "ch-1",
			hostnameStatus: "pending",
			sslStatus: "pending_validation",
			ownership: { name: "_cf-custom-hostname.notes.example.com", value: "abc" },
			errors: ["custom hostname does not CNAME to this zone.", "waiting"],
		});
	});

	it("re-validates with a PATCH of the original SSL settings", async () => {
		const seen: { url: string; init: RequestInit }[] = [];
		const fetcher = (async (url: string, init: RequestInit) => {
			seen.push({ url, init });
			return Response.json({ success: true, result: { id: "ch-1", status: "active", ssl: { status: "pending_validation" } } });
		}) as unknown as typeof fetch;
		const state = await cloudflareSaas(config, fetcher).revalidateHostname("ch-1");
		expect(seen[0].url).toBe(`https://api.cloudflare.com/client/v4/zones/${ZONE}/custom_hostnames/ch-1`);
		expect(seen[0].init.method).toBe("PATCH");
		expect(JSON.parse(String(seen[0].init.body))).toEqual({ ssl: { method: "http", type: "dv" } });
		expect(state).toMatchObject({ hostnameStatus: "active", sslStatus: "pending_validation" });
	});

	it("routes the hostname to the notes worker", async () => {
		let body: unknown;
		const fetcher = (async (url: string, init: RequestInit) => {
			expect(url).toBe(`https://api.cloudflare.com/client/v4/zones/${ZONE}/workers/routes`);
			body = JSON.parse(String(init.body));
			return Response.json({ success: true, result: { id: "r-1" } });
		}) as unknown as typeof fetch;
		expect(await cloudflareSaas(config, fetcher).createRoute("notes.example.com")).toBe("r-1");
		expect(body).toEqual({ pattern: "notes.example.com/*", script: "notes-pphat-me" });
	});

	it("raises Cloudflare's error code, and treats a missing resource as deleted", async () => {
		const dup = (async () =>
			Response.json({ success: false, errors: [{ code: DUPLICATE_HOSTNAME, message: "Duplicate custom hostname found." }], result: null }, { status: 409 })) as unknown as typeof fetch;
		await expect(cloudflareSaas(config, dup).createHostname("notes.example.com")).rejects.toMatchObject({ code: DUPLICATE_HOSTNAME, status: 409 });

		const gone = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
		await expect(cloudflareSaas(config, gone).deleteHostname("ch-1")).resolves.toBeUndefined();
		await expect(cloudflareSaas(config, gone).deleteRoute("r-1")).resolves.toBeUndefined();
	});
});

describe("/v1/api/notes-domain over HTTP", () => {
	it("needs a signed-in user", async () => {
		expect((await SELF.fetch(URL_DOMAIN)).status).toBe(401);
		expect((await SELF.fetch(URL_DOMAIN, { method: "PUT", body: "{}" })).status).toBe(401);
	});

	it("is null by default (notes.pphat.me)", async () => {
		const res = await SELF.fetch(URL_DOMAIN, { headers: await headersFor(ALICE) });
		expect(res.status).toBe(200);
		expect(await json(res)).toBeNull();
	});

	it("validates the hostname, then answers 503 while custom domains aren't set up", async () => {
		const h = await headersFor(ALICE);
		expect((await SELF.fetch(URL_DOMAIN, { method: "PUT", headers: h, body: JSON.stringify({ hostname: "notes.pphat.me" }) })).status).toBe(422);
		expect((await SELF.fetch(URL_DOMAIN, { method: "PUT", headers: h, body: "nope" })).status).toBe(400);
		expect((await SELF.fetch(URL_DOMAIN, { method: "PUT", headers: h, body: JSON.stringify({ hostname: "notes.example.com" }) })).status).toBe(503);
		const row = await env.DB.prepare("SELECT 1 FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first();
		expect(row).toBeNull();
	});
});

describe("NotesDomainController with Cloudflare", () => {
	it("adds a domain: Cloudflare hostname, Workers route and the DNS records to add", async () => {
		const cf = fakeSaas();
		const res = await NotesDomainController.put(put("Notes.Example.com"), ON, ALICE.id, cf.factory);
		expect(res.status).toBe(201);
		const data = await json(res);
		expect(data).toMatchObject({
			hostname: "notes.example.com",
			url: "https://notes.example.com",
			state: "pending",
			hostnameStatus: "pending",
			sslStatus: "pending_validation",
			errors: ["custom hostname does not CNAME to this zone."],
		});
		expect(data.records).toEqual([
			{ type: "CNAME", name: "notes.example.com", value: "custom.notes.pphat.me", required: true },
			{ type: "TXT", name: "_cf-custom-hostname.x", value: "token-123", required: false },
		]);
		expect(cf.calls).toEqual(["createHostname notes.example.com", "createRoute notes.example.com"]);

		const row = await env.DB.prepare("SELECT cf_hostname_id, cf_route_id FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first();
		expect(row).toEqual({ cf_hostname_id: "ch-1", cf_route_id: "route-1" });
	});

	it("keeps one domain per user and one user per domain", async () => {
		const cf = fakeSaas();
		expect((await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory)).status).toBe(201);
		expect((await NotesDomainController.put(put("other.example.com"), ON, ALICE.id, cf.factory)).status).toBe(409);
		expect((await NotesDomainController.put(put("notes.example.com"), ON, BOB.id, cf.factory)).status).toBe(409);
		expect((await NotesDomainController.put(put("custom.notes.pphat.me"), ON, BOB.id, cf.factory)).status).toBe(422);
		expect(cf.calls.filter((c) => c.startsWith("createHostname"))).toHaveLength(1);
	});

	it("rolls back when Cloudflare fails part way", async () => {
		const cf = fakeSaas({
			createRoute: async () => {
				throw new CloudflareError("route conflict", 500, null);
			},
		});
		const res = await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory);
		expect(res.status).toBe(502);
		expect(cf.calls).toEqual(["createHostname notes.example.com", "deleteHostname ch-1"]);
		expect(await env.DB.prepare("SELECT 1 FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first()).toBeNull();
	});

	it("answers 409 when the hostname is already on Cloudflare", async () => {
		const cf = fakeSaas({
			createHostname: async () => {
				throw new CloudflareError("Duplicate custom hostname found.", 409, DUPLICATE_HOSTNAME);
			},
		});
		expect((await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory)).status).toBe(409);
		expect(await env.DB.prepare("SELECT 1 FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first()).toBeNull();
	});

	it("checks the status with Cloudflare", async () => {
		const cf = fakeSaas();
		await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory);
		const res = await NotesDomainController.check(new Request(URL_DOMAIN, { method: "POST" }), ON, ALICE.id, cf.factory);
		expect(res.status).toBe(200);
		const data = await json(res);
		expect(data).toMatchObject({ state: "active", hostnameStatus: "active", sslStatus: "active", errors: [] });
		expect(data.checkedAt).toEqual(expect.any(String));
		// Pending: Cloudflare is asked to validate again. Active: only read.
		expect(cf.calls.slice(-1)).toEqual(["revalidateHostname ch-1"]);
		await NotesDomainController.check(new Request(URL_DOMAIN, { method: "POST" }), ON, ALICE.id, cf.factory);
		expect(cf.calls.slice(-1)).toEqual(["getHostname ch-1"]);

		expect((await NotesDomainController.check(new Request(URL_DOMAIN), ON, BOB.id, cf.factory)).status).toBe(404);
	});

	it("registers the hostname again when Cloudflare has lost it, keeping the route", async () => {
		const cf = fakeSaas({
			revalidateHostname: async () => {
				throw new CloudflareError("The custom hostname was not found.", 404, HOSTNAME_NOT_FOUND);
			},
		});
		await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory);
		const res = await NotesDomainController.check(new Request(URL_DOMAIN, { method: "POST" }), ON, ALICE.id, cf.factory);
		expect(res.status).toBe(200);
		expect(cf.calls.slice(-1)).toEqual(["createHostname notes.example.com"]);
		const row = await env.DB.prepare("SELECT cf_hostname_id, cf_route_id FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first();
		expect(row).toEqual({ cf_hostname_id: "ch-2", cf_route_id: "route-1" });
	});

	it("removes the route, the Cloudflare hostname and the row", async () => {
		const cf = fakeSaas();
		await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory);
		const res = await NotesDomainController.remove(new Request(URL_DOMAIN, { method: "DELETE" }), ON, ALICE.id, cf.factory);
		expect(res.status).toBe(204);
		expect(cf.calls.slice(-2)).toEqual(["deleteRoute route-1", "deleteHostname ch-1"]);
		expect(await env.DB.prepare("SELECT 1 FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first()).toBeNull();
		expect((await NotesDomainController.remove(new Request(URL_DOMAIN), ON, ALICE.id, cf.factory)).status).toBe(404);
	});

	it("keeps the row when Cloudflare can't remove it, so the user can retry", async () => {
		const cf = fakeSaas();
		await NotesDomainController.put(put("notes.example.com"), ON, ALICE.id, cf.factory);
		const failing = fakeSaas({
			deleteHostname: async () => {
				throw new CloudflareError("down", 500, null);
			},
		});
		expect((await NotesDomainController.remove(new Request(URL_DOMAIN), ON, ALICE.id, failing.factory)).status).toBe(502);
		expect(await env.DB.prepare("SELECT 1 FROM notes_domains WHERE user_id = ?1").bind(ALICE.id).first()).not.toBeNull();
	});
});
