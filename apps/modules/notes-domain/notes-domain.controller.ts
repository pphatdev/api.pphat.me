import { Res } from "../../shared/helpers/response";
import { CloudflareError, DUPLICATE_HOSTNAME, HOSTNAME_NOT_FOUND, cloudflareSaas, saasConfig, type SaasClient, type SaasConfig } from "./cloudflare-saas";
import { domainState, normalizeHostname, type DnsRecord, type NotesDomain, type NotesDomainRow } from "./notes-domain.interface";
import { NotesDomainRepository } from "./notes-domain.repo";

/** Lets tests swap Cloudflare for a fake. */
export type SaasFactory = (config: SaasConfig) => SaasClient;
const defaultSaas: SaasFactory = (config) => cloudflareSaas(config);

const json = (status: number, error: string) =>
	new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });
const notConfigured = () => json(503, "Custom domains aren't set up yet");
const cloudflareFailed = () => json(502, "Couldn't reach Cloudflare, try again in a moment");

/** Cloudflare's own status, code and message (never the token), for `wrangler tail` / observability. */
function logCloudflare(step: string, err: CloudflareError): void {
	console.error(`notes-domain: ${step} failed`, { status: err.status, code: err.code, message: err.message });
}

function parseErrors(raw: string): string[] {
	try {
		const v = JSON.parse(raw);
		return Array.isArray(v) ? v.filter((e): e is string => typeof e === "string") : [];
	} catch {
		return [];
	}
}

function toPublic(row: NotesDomainRow, target: string | null): NotesDomain {
	const records: DnsRecord[] = [];
	if (target) records.push({ type: "CNAME", name: row.hostname, value: target, required: true });
	if (row.ownership_name && row.ownership_value) {
		records.push({ type: "TXT", name: row.ownership_name, value: row.ownership_value, required: false });
	}
	return {
		hostname: row.hostname,
		url: `https://${row.hostname}`,
		state: domainState(row.hostname_status, row.ssl_status),
		hostnameStatus: row.hostname_status,
		sslStatus: row.ssl_status,
		records,
		errors: parseErrors(row.errors),
		createdAt: row.created_at,
		checkedAt: row.checked_at,
	};
}

export class NotesDomainController {
	/** @description The caller's domain, or `data: null` when they use notes.pphat.me. */
	static async get(_request: Request, env: Env, userId: string): Promise<Response> {
		const row = await new NotesDomainRepository(env.DB).findByUser(userId);
		return Res.ok(row ? toPublic(row, saasConfig(env)?.target ?? null) : null);
	}

	/**
	 * @description Add the caller's domain: claim it, create the Cloudflare custom hostname and
	 * the Workers route. 409 when the caller already has one (remove it first) or it's taken.
	 */
	static async put(request: Request, env: Env, userId: string, saas: SaasFactory = defaultSaas): Promise<Response> {
		const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!body || typeof body !== "object" || Array.isArray(body)) return Res.badRequest("Invalid JSON body");
		const hostname = normalizeHostname(body.hostname);
		if (!hostname) return Res.unprocessable("hostname must be a domain you own, e.g. notes.example.com");

		const config = saasConfig(env);
		if (!config) return notConfigured();
		const repo = new NotesDomainRepository(env.DB);
		if (hostname === config.target) return Res.unprocessable("hostname must be a domain you own, e.g. notes.example.com");

		const mine = await repo.findByUser(userId);
		if (mine) return Res.conflict(mine.hostname === hostname ? "You already added this domain" : "Remove your current domain first");
		if (!(await repo.insert(userId, hostname))) return Res.conflict("That domain is already in use");

		const cf = saas(config);
		let hostnameId: string | null = null;
		try {
			const state = await cf.createHostname(hostname);
			hostnameId = state.id;
			const routeId = await cf.createRoute(hostname);
			await repo.saveCloudflare(userId, { hostnameId, routeId }, state);
		} catch (err) {
			// Undo the claim (and the hostname, if it was created) so the user can try again.
			if (hostnameId) await cf.deleteHostname(hostnameId).catch(() => undefined);
			await repo.remove(userId);
			if (err instanceof CloudflareError) {
				logCloudflare(hostnameId ? "create route" : "create hostname", err);
				if (err.code === DUPLICATE_HOSTNAME) return Res.conflict("That domain is already in use");
				if (err.status === 400 || err.status === 422) return Res.unprocessable(`Cloudflare can't use that domain: ${err.message}`);
				return cloudflareFailed();
			}
			throw err;
		}
		return Res.created(toPublic((await repo.findByUser(userId))!, config.target));
	}

	/** @description Ask Cloudflare for the domain's current status and store it. */
	static async check(_request: Request, env: Env, userId: string, saas: SaasFactory = defaultSaas): Promise<Response> {
		const repo = new NotesDomainRepository(env.DB);
		const row = await repo.findByUser(userId);
		if (!row) return Res.notFound("You haven't added a domain");
		const config = saasConfig(env);
		if (!config) return notConfigured();
		if (!row.cf_hostname_id) return Res.ok(toPublic(row, config.target));
		try {
			// Cloudflare only re-validates when asked, so a pending domain gets a PATCH (re-check);
			// an active one is just read.
			const cf = saas(config);
			const live = domainState(row.hostname_status, row.ssl_status) === "active";
			try {
				await repo.saveState(userId, live ? await cf.getHostname(row.cf_hostname_id) : await cf.revalidateHostname(row.cf_hostname_id));
			} catch (err) {
				// Cloudflare no longer has the hostname (deleted from the dashboard, or dropped while
				// the zone was being set up): register it again and keep the route.
				if (!(err instanceof CloudflareError && err.code === HOSTNAME_NOT_FOUND)) throw err;
				const state = await cf.createHostname(row.hostname);
				await repo.saveCloudflare(userId, { hostnameId: state.id, routeId: row.cf_route_id }, state);
			}
		} catch (err) {
			if (err instanceof CloudflareError) {
				logCloudflare("check", err);
				return cloudflareFailed();
			}
			throw err;
		}
		return Res.ok(toPublic((await repo.findByUser(userId))!, config.target));
	}

	/** @description Remove the caller's domain: its Workers route, its Cloudflare custom hostname, then the row. */
	static async remove(_request: Request, env: Env, userId: string, saas: SaasFactory = defaultSaas): Promise<Response> {
		const repo = new NotesDomainRepository(env.DB);
		const row = await repo.findByUser(userId);
		if (!row) return Res.notFound("You haven't added a domain");
		if (row.cf_route_id || row.cf_hostname_id) {
			const config = saasConfig(env);
			if (!config) return notConfigured();
			const cf = saas(config);
			try {
				if (row.cf_route_id) await cf.deleteRoute(row.cf_route_id);
				if (row.cf_hostname_id) await cf.deleteHostname(row.cf_hostname_id);
			} catch (err) {
				if (err instanceof CloudflareError) {
					logCloudflare("remove", err);
					return cloudflareFailed();
				}
				throw err;
			}
		}
		await repo.remove(userId);
		return Res.noContent();
	}
}
