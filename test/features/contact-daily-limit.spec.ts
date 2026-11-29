import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { MAX_CONTACT_MESSAGES_PER_DAY } from "../../apps/modules/contact/contact.controller";

const SELF = exports.default;
const URL_ = "http://example.com/v1/api/contact";

const send = (ip: string, extra: Record<string, string> = {}) =>
	SELF.fetch(URL_, {
		method: "POST",
		headers: { "Content-Type": "application/json", "cf-connecting-ip": ip, ...extra },
		body: JSON.stringify({ name: "Visitor", email: "visitor@example.test", subject: "Hello", message: "A message long enough to pass validation." }),
	});

beforeAll(async () => {
	await seedDatabase(env.DB);
});

describe("Get in touch: daily limit per visitor", () => {
	it(`allows ${MAX_CONTACT_MESSAGES_PER_DAY} messages per IP per day, then 429`, async () => {
		const ip = "203.0.113.10";
		for (let i = 0; i < MAX_CONTACT_MESSAGES_PER_DAY; i++) {
			expect((await send(ip)).status).toBe(201);
		}
		const blocked = await send(ip);
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get("Retry-After")).toBe("86400");
		expect(((await blocked.json()) as any).error).toMatch(/5 messages a day/);
		const stored = await env.DB.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE ip_address = ?1").bind(ip).first<{ n: number }>();
		expect(stored?.n).toBe(MAX_CONTACT_MESSAGES_PER_DAY);
	});

	it("doesn't affect other visitors", async () => {
		expect((await send("203.0.113.11")).status).toBe(201);
	});

	it("counts only the last 24 hours", async () => {
		const ip = "203.0.113.12";
		const old = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
		for (let i = 0; i < MAX_CONTACT_MESSAGES_PER_DAY; i++) {
			await env.DB.prepare(
				"INSERT INTO contact_messages (id, name, email, subject, message, ip_address, user_agent, created_at) VALUES (?1, 'Old', 'o@example.test', '', 'old message text', ?2, 'test', ?3)",
			).bind(crypto.randomUUID(), ip, old).run();
		}
		expect((await send(ip)).status).toBe(201);
	});

	it("ignores a forwarded IP without the proxy secret (can't dodge the limit)", async () => {
		const ip = "203.0.113.13";
		for (let i = 0; i < MAX_CONTACT_MESSAGES_PER_DAY; i++) await send(ip);
		const spoofed = await send(ip, { "x-admin-client-ip": "198.51.100.99", "x-admin-proxy-secret": "guess" });
		expect(spoofed.status).toBe(429);
	});
});
