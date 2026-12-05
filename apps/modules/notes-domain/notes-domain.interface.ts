/**
 * A user's own domain for the notes app. Everyone uses notes.pphat.me by default; a user can
 * add one domain of their own (e.g. notes.example.com) that CNAMEs to NOTES_DOMAIN_TARGET.
 * Cloudflare for SaaS verifies it and issues the certificate; a Workers route sends it to the
 * notes worker.
 */

export const HOSTNAME_MAX = 253;

/** Overall state shown to the user. */
export type NotesDomainState = "pending" | "active" | "failed";

/** A DNS record the user adds at their DNS provider. */
export interface DnsRecord {
	type: "CNAME" | "TXT";
	name: string;
	value: string;
	/** Whether the user must add it, or only if verification stalls. */
	required: boolean;
}

/** Public shape (GET /notes-domain). */
export interface NotesDomain {
	hostname: string;
	url: string;
	state: NotesDomainState;
	/** Cloudflare's custom hostname status (e.g. pending, active). */
	hostnameStatus: string;
	/** Cloudflare's certificate status (e.g. pending_validation, active). */
	sslStatus: string;
	records: DnsRecord[];
	/** Cloudflare's verification messages, if any. */
	errors: string[];
	createdAt: string;
	checkedAt: string | null;
}

/** notes_domains row. */
export interface NotesDomainRow {
	user_id: string;
	hostname: string;
	cf_hostname_id: string | null;
	cf_route_id: string | null;
	hostname_status: string;
	ssl_status: string;
	ownership_name: string | null;
	ownership_value: string | null;
	errors: string;
	created_at: string;
	updated_at: string;
	checked_at: string | null;
}

/** What Cloudflare reports about a custom hostname. */
export interface CustomHostnameState {
	id: string;
	hostnameStatus: string;
	sslStatus: string;
	ownership: { name: string; value: string } | null;
	errors: string[];
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** Hosts that can't be a user's domain: ours, and shared platform domains. */
const RESERVED = ["pphat.me", "workers.dev", "pages.dev", "localhost", "local", "test", "example", "invalid"];

/**
 * Normalise a domain the user typed: lowercase ASCII hostname (IDNs in xn-- form), no
 * scheme, path, port or trailing dot, at least two labels, not one of ours.
 * @returns The hostname, or null when it isn't usable.
 */
export function normalizeHostname(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const host = value.trim().toLowerCase().replace(/\.$/, "");
	if (!host || host.length > HOSTNAME_MAX) return null;
	const labels = host.split(".");
	if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
	if (!TLD.test(labels[labels.length - 1])) return null;
	if (RESERVED.some((r) => host === r || host.endsWith(`.${r}`))) return null;
	return host;
}

/** Ready once Cloudflare has activated both the hostname and its certificate. */
export function domainState(hostnameStatus: string, sslStatus: string): NotesDomainState {
	if (hostnameStatus === "active" && sslStatus === "active") return "active";
	const failed = ["blocked", "moved", "deleted", "pending_deletion", "test_failed"];
	if (failed.includes(hostnameStatus) || sslStatus.endsWith("_timed_out") || ["expired", "deleted", "inactive"].includes(sslStatus)) {
		return "failed";
	}
	return "pending";
}

export interface INotesDomainRepository {
	findByUser(userId: string): Promise<NotesDomainRow | null>;
	findByHostname(hostname: string): Promise<NotesDomainRow | null>;
	/** Claim the hostname for the user; false when the user or hostname already has a row. */
	insert(userId: string, hostname: string): Promise<boolean>;
	saveCloudflare(userId: string, ids: { hostnameId: string; routeId: string | null }, state: CustomHostnameState): Promise<void>;
	saveState(userId: string, state: CustomHostnameState): Promise<void>;
	remove(userId: string): Promise<void>;
}
