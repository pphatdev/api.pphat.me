import type { CustomHostnameState } from "./notes-domain.interface";

/**
 * Cloudflare for SaaS (custom hostnames) and Workers routes on the pphat.me zone.
 * https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/
 *
 * Each user domain gets its own `<hostname>/*` route to the notes worker rather than one
 * route for every host, which would also catch the zone's own hosts (api, admin, ...).
 * Token permissions: Zone / SSL and Certificates: Edit, Zone / Workers Routes: Edit.
 */

const CF_API = "https://api.cloudflare.com/client/v4";
const ZONE_ID_RE = /^[a-f0-9]{32}$/;
const WORKER_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

export interface SaasConfig {
	zoneId: string;
	token: string;
	/** What users CNAME their domain to (the SaaS fallback origin), e.g. custom.notes.pphat.me. */
	target: string;
	/** Worker the domain's route points at. */
	worker: string;
}

/** Config from env, or null when custom domains aren't set up. */
export function saasConfig(env: Env): SaasConfig | null {
	const zoneId = env.NOTES_DOMAIN_ZONE_ID?.trim() ?? "";
	const token = env.NOTES_DOMAIN_CF_TOKEN?.trim() ?? "";
	const target = env.NOTES_DOMAIN_TARGET?.trim().toLowerCase() ?? "";
	const worker = env.NOTES_DOMAIN_WORKER?.trim() || "notes-pphat-me";
	if (!ZONE_ID_RE.test(zoneId) || !token || !target || !WORKER_RE.test(worker)) return null;
	return { zoneId, token, target, worker };
}

/** Cloudflare refused or failed; `code` is Cloudflare's first error code, if any. */
export class CloudflareError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: number | null,
	) {
		super(message);
	}
}

/** Cloudflare's error code for "Duplicate custom hostname found". */
export const DUPLICATE_HOSTNAME = 1406;
/** Cloudflare's error code for "The custom hostname was not found". */
export const HOSTNAME_NOT_FOUND = 1436;

export interface SaasClient {
	createHostname(hostname: string): Promise<CustomHostnameState>;
	getHostname(id: string): Promise<CustomHostnameState>;
	/** Ask Cloudflare to validate again now (a PATCH with the original SSL settings). */
	revalidateHostname(id: string): Promise<CustomHostnameState>;
	/** No error when it's already gone. */
	deleteHostname(id: string): Promise<void>;
	/** Route `<hostname>/*` to the notes worker; returns the route id. */
	createRoute(hostname: string): Promise<string>;
	/** No error when it's already gone. */
	deleteRoute(id: string): Promise<void>;
}

interface CfEnvelope<T> {
	success: boolean;
	errors?: { code?: number; message?: string }[];
	result: T;
}

interface CfCustomHostname {
	id: string;
	status?: string;
	ssl?: { status?: string; validation_errors?: { message?: string }[] };
	ownership_verification?: { type?: string; name?: string; value?: string };
	verification_errors?: string[];
}

function toState(h: CfCustomHostname): CustomHostnameState {
	const ov = h.ownership_verification;
	const errors = [...(h.verification_errors ?? []), ...(h.ssl?.validation_errors ?? []).map((e) => e.message ?? "")]
		.map((e) => String(e).trim())
		.filter(Boolean)
		.slice(0, 10);
	return {
		id: h.id,
		hostnameStatus: h.status ?? "pending",
		sslStatus: h.ssl?.status ?? "initializing",
		ownership: ov?.name && ov.value ? { name: ov.name, value: ov.value } : null,
		errors,
	};
}

export function cloudflareSaas(config: SaasConfig, fetcher: typeof fetch = fetch): SaasClient {
	const zone = `${CF_API}/zones/${config.zoneId}`;

	async function call<T>(method: string, path: string, body?: unknown, okMissing = false): Promise<T | null> {
		const res = await fetcher(`${zone}${path}`, {
			method,
			headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		if (okMissing && res.status === 404) return null;
		const data = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
		if (!res.ok || !data?.success) {
			const first = data?.errors?.[0];
			throw new CloudflareError(first?.message ?? `Cloudflare answered ${res.status}`, res.status, first?.code ?? null);
		}
		return data.result;
	}

	return {
		async createHostname(hostname) {
			// HTTP validation: Cloudflare validates the certificate once the CNAME is in place.
			const h = await call<CfCustomHostname>("POST", "/custom_hostnames", { hostname, ssl: { method: "http", type: "dv" } });
			return toState(h!);
		},
		async getHostname(id) {
			return toState((await call<CfCustomHostname>("GET", `/custom_hostnames/${encodeURIComponent(id)}`))!);
		},
		async revalidateHostname(id) {
			const h = await call<CfCustomHostname>("PATCH", `/custom_hostnames/${encodeURIComponent(id)}`, { ssl: { method: "http", type: "dv" } });
			return toState(h!);
		},
		async deleteHostname(id) {
			await call("DELETE", `/custom_hostnames/${encodeURIComponent(id)}`, undefined, true);
		},
		async createRoute(hostname) {
			const r = await call<{ id: string }>("POST", "/workers/routes", { pattern: `${hostname}/*`, script: config.worker });
			return r!.id;
		},
		async deleteRoute(id) {
			await call("DELETE", `/workers/routes/${encodeURIComponent(id)}`, undefined, true);
		},
	};
}
