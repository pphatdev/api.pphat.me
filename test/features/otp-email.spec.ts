import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../../apps/shared/helpers/test-cases";
import { deliverOtp } from "../../apps/modules/auth/auth.controller";
import { contactRecipient, mailerFromEnv, resendMailer, smtpIpv4, type OutgoingMail } from "../../apps/modules/auth/email.service";

const SELF = exports.default;
const SMTP = { ...env, SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_USER: "me@example.test", SMTP_FROM: "Me <me@example.test>", SMTP_PASS: "app-password" } as Env;

beforeAll(async () => {
	await seedDatabase(env.DB);
});

describe("deliverOtp", () => {
	it("skips when no transport is configured", async () => {
		const result = await deliverOtp("a@example.test", "123456", { ...SMTP, SMTP_PASS: "" } as Env, null);
		expect(result).toBe("skipped");
	});

	it("sends the rendered code email", async () => {
		const sent: OutgoingMail[] = [];
		const result = await deliverOtp("a@example.test", "123456", SMTP, async (mail) => {
			sent.push(mail);
		});
		expect(result).toBe("sent");
		expect(sent).toHaveLength(1);
		expect(sent[0].to).toBe("a@example.test");
		expect(sent[0].subject).toBe("Your verification code");
		expect(sent[0].text).toContain("123456");
		expect(sent[0].html).toContain("123456");
	});

	it("reports a failed send instead of throwing", async () => {
		const result = await deliverOtp("a@example.test", "123456", SMTP, async () => {
			throw new Error("Resend rejected the email (403)");
		});
		expect(result).toBe("failed");
	});
});

describe("mailerFromEnv", () => {
	it("prefers Resend when RESEND_API_KEY is set", () => {
		expect(mailerFromEnv({ ...SMTP, RESEND_API_KEY: "re_test", EMAIL_FROM: "PPhat <noreply@pphat.me>" } as Env)).toBeTypeOf("function");
	});

	it("falls back to SMTP, and to null when nothing is configured", () => {
		expect(mailerFromEnv(SMTP)).toBeTypeOf("function");
		expect(mailerFromEnv({ ...SMTP, SMTP_PASS: "", RESEND_API_KEY: "" } as Env)).toBeNull();
	});

	it("contact mail goes to CONTACT_TO, else the SMTP login", () => {
		expect(contactRecipient({ ...SMTP, CONTACT_TO: "owner@example.test" } as Env)).toBe("owner@example.test");
		expect(contactRecipient(SMTP)).toBe("me@example.test");
	});
});

describe("resendMailer", () => {
	it("posts the message to the Resend API with the key and sender", async () => {
		const calls: { url: string; init: RequestInit }[] = [];
		const fakeFetch = (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
		}) as unknown as typeof fetch;
		await resendMailer("re_test", "PPhat <noreply@pphat.me>", fakeFetch)({
			to: "a@example.test",
			subject: "Hi",
			text: "plain",
			html: "<p>html</p>",
			replyTo: "Sender <s@example.test>",
		});
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe("https://api.resend.com/emails");
		expect(calls[0].init.method).toBe("POST");
		expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
		expect(JSON.parse(String(calls[0].init.body))).toEqual({
			from: "PPhat <noreply@pphat.me>",
			to: ["a@example.test"],
			subject: "Hi",
			text: "plain",
			html: "<p>html</p>",
			reply_to: "Sender <s@example.test>",
		});
	});

	it("throws with the provider's status when Resend rejects the email", async () => {
		const fakeFetch = (async () => new Response('{"message":"domain not verified"}', { status: 403 })) as unknown as typeof fetch;
		await expect(
			resendMailer("re_test", "PPhat <noreply@pphat.me>", fakeFetch)({ to: "a@example.test", subject: "x", text: "x", html: "x" }),
		).rejects.toThrow(/403.*domain not verified/);
	});
});

describe("Registration without SMTP (tests, local dev)", () => {
	it("still creates the account and stores a code", async () => {
		const email = `otp-${Date.now()}@example.test`;
		const res = await SELF.fetch("http://example.com/v1/api/auth/email/register", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email, name: "Otp", password: "longenough1" }),
		});
		expect(res.status).toBe(201);
		const row = await env.DB.prepare("SELECT code FROM email_otps WHERE email = ?1 AND used = 0").bind(email).first<{ code: string }>();
		expect(row?.code).toMatch(/^\d{6}$/);
	});
});

describe("wrangler.jsonc SMTP settings", () => {
	it("logs in with a bare address and sends with a display name", async () => {
		const config = (await import("../../wrangler.jsonc?raw")).default as string;
		const user = /"SMTP_USER":\s*"([^"]*)"/.exec(config)?.[1] ?? "";
		expect(user).toMatch(/^[^<>\s]+@[^<>\s]+$/);
	});
});

describe("smtpIpv4", () => {
	it("uses the first IPv4 address", async () => {
		expect(await smtpIpv4("smtp.example.test", async () => ["192.0.2.10", "192.0.2.11"])).toBe("192.0.2.10");
	});

	it("falls back to the hostname (null) when there is no IPv4 or the lookup fails", async () => {
		expect(await smtpIpv4("smtp.example.test", async () => [])).toBeNull();
		expect(await smtpIpv4("smtp.example.test", async () => { throw new Error("ENOTFOUND"); })).toBeNull();
	});

	it("passes IPv4 literals through and never returns IPv6", async () => {
		expect(await smtpIpv4("192.0.2.5")).toBe("192.0.2.5");
		expect(await smtpIpv4("2001:db8::1")).toBeNull();
	});
});

describe("OTP_DEV_LOG (local development)", () => {
	const never = async () => { throw new Error("should not send"); };

	it("prints instead of emailing when APP_URL is localhost", async () => {
		const local = { ...SMTP, OTP_DEV_LOG: "1", APP_URL: "http://localhost:8787" } as Env;
		expect(await deliverOtp("a@example.test", "123456", local, never)).toBe("skipped");
	});

	it("is ignored in production", async () => {
		let sent = false;
		const prod = { ...SMTP, OTP_DEV_LOG: "1", APP_URL: "https://api.pphat.me" } as Env;
		expect(await deliverOtp("a@example.test", "123456", prod, async () => { sent = true; })).toBe("sent");
		expect(sent).toBe(true);
	});
});
