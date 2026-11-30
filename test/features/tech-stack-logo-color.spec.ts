import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getAdminHeaders, getAuthHeaders, seedDatabase } from "../../apps/shared/helpers/test-cases";

const SELF = exports.default;
const BASE = "http://example.com/v1/api";
let adminH: Record<string, string>;
let authH: Record<string, string>;

const create = (body: unknown) =>
	SELF.fetch(`${BASE}/tech-stacks`, { method: "POST", headers: adminH, body: JSON.stringify(body) });
const patch = (id: number, body: unknown) =>
	SELF.fetch(`${BASE}/tech-stacks/${id}`, { method: "PATCH", headers: adminH, body: JSON.stringify(body) });

beforeAll(async () => {
	await seedDatabase(env.DB);
	adminH = await getAdminHeaders(env.JWT_SECRET);
	authH = await getAuthHeaders(env.JWT_SECRET);
});

describe("Tech stack logo colour", () => {
	it("stores a colour (logo_color or logoColor) and returns it as logoColor", async () => {
		const a = (await (await create({ name: "React", logo_url: "https://x.test/react.svg", logo_color: "#61DAFB" })).json()) as any;
		expect(a.logoColor).toBe("#61dafb");
		const b = (await (await create({ name: "Vue", logoColor: "#4FC08D" })).json()) as any;
		expect(b.logoColor).toBe("#4fc08d");
	});

	it("expands #rgb to #rrggbb", async () => {
		const res = await create({ name: "Short", logo_color: "#ABC" });
		expect(((await res.json()) as any).logoColor).toBe("#aabbcc");
	});

	it("accepts currentColor (follow the theme text colour), case-insensitively", async () => {
		const res = await create({ name: "Next.js", logo_color: "CURRENTCOLOR" });
		expect(((await res.json()) as any).logoColor).toBe("currentColor");
	});

		it("defaults to null (logo shown as-is)", async () => {
		const res = await create({ name: "Plain" });
		expect(((await res.json()) as any).logoColor).toBeNull();
	});

	it.each(["red", "#12345", "#gggggg", "61dafb", "url(javascript:alert(1))", "#61dafb; background:url(x)", 123])(
		"rejects %j (422)",
		async (color) => {
			expect((await create({ name: "Bad", logo_color: color })).status).toBe(422);
		},
	);

	it("updates and clears the colour; other fields untouched", async () => {
		const t = (await (await create({ name: "Laravel", logo_url: "https://x.test/l.svg", logo_color: "#ff2d20" })).json()) as any;
		const changed = (await (await patch(t.id, { logoColor: "#000000" })).json()) as any;
		expect(changed.logoColor).toBe("#000000");
		const cleared = (await (await patch(t.id, { logo_color: null })).json()) as any;
		expect(cleared.logoColor).toBeNull();
		expect(cleared.logoUrl).toBe("https://x.test/l.svg");
		expect((await patch(t.id, { logo_color: "blue" })).status).toBe(422);
	});

	it("is exposed on public reads and in the skills and experience timeline joins", async () => {
		const t = (await (await create({ name: "Tailwind CSS", logo_url: "https://x.test/tw.svg", logo_color: "#06b6d4" })).json()) as any;
		expect(((await (await SELF.fetch(`${BASE}/tech-stacks/${t.id}`)).json()) as any).logoColor).toBe("#06b6d4");

		const skill = await SELF.fetch(`${BASE}/skills`, { method: "POST", headers: adminH, body: JSON.stringify({ tech_stack_id: t.id }) });
		expect(skill.status).toBe(201);
		const skills = (await (await SELF.fetch(`${BASE}/skills?limit=100`, { headers: authH })).json()) as any;
		const ref = skills.data.map((s: any) => s.techStack).find((ts: any) => ts?.icon === "https://x.test/tw.svg");
		expect(ref.iconColor).toBe("#06b6d4");

		const exp = (await (await SELF.fetch(`${BASE}/experiences`, {
			method: "POST",
			headers: adminH,
			body: JSON.stringify({ title: "Dev", company: "ColorCo", start_date: "2024-01-01", status: 1 }),
		})).json()) as any;
		await SELF.fetch(`${BASE}/experiences/${exp.id}/skills/${t.id}`, { method: "POST", headers: adminH });
		const timeline = (await (await SELF.fetch(`${BASE}/experiences/timeline`)).json()) as any;
		const list = Array.isArray(timeline) ? timeline : timeline.data;
		const company = list.find((c: any) => c.company === "ColorCo");
		expect(company.roles[0].skills).toEqual([{ name: "Tailwind CSS", icon: "https://x.test/tw.svg", iconColor: "#06b6d4", url: "" }]);
	});
});
