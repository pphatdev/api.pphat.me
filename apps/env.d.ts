// Declaration-merged onto the generated `Env` interface in
// `worker-configuration.d.ts`. Kept in a separate file so `wrangler types`
// can regenerate the base without stomping these additions.
//
// Optional (?) because tests, local dev, and any deployment that hasn't yet
// provisioned the Rate Limiting bindings will not have these on `env`. The
// middleware handles absence by failing open (see rate-limit.middleware.ts).

interface __RateLimiterBindings {
	RATE_LIMITER_AUTH?: RateLimit;
	RATE_LIMITER_READ?: RateLimit;
	RATE_LIMITER_WRITE?: RateLimit;
	RATE_LIMITER_ENGAGEMENT?: RateLimit;
	RATE_LIMITER_CONTACT?: RateLimit;
}

interface __ExtraSecrets {
	/**
	 * Optional secret for HMAC-hashing visitor IPs in `visitor_logs.ip_hash`
	 * (#22). Set with `wrangler secret put IP_HASH_SECRET`. Without it, the
	 * middleware falls back to plain SHA-256, which is still deterministic and
	 * brute-forceable against the IPv4 space.
	 */
	IP_HASH_SECRET?: string;
	/**
	 * Shared secret the admin panel's proxy (admin.pphat.me/backend/*) sends in
	 * `X-Admin-Proxy-Secret`. When it matches, the API trusts the forwarded
	 * `X-Admin-Client-IP` for rate limiting and traffic logs. Set with
	 * `wrangler secret put ADMIN_PROXY_SECRET` (same value on both Workers).
	 */
	ADMIN_PROXY_SECRET?: string;
	/**
	 * Database driver: `d1` (default), `local` or `turso`. `local` is an alias
	 * of `d1` (the D1 binding; local SQLite under `wrangler dev`). With
	 * `turso`, `env.DB` is swapped for a D1-compatible libSQL adapter
	 * (apps/shared/db).
	 */
	DB_DRIVER?: 'd1' | 'local' | 'turso' | (string & {});
	/** Turso database URL, e.g. `libsql://<db>-<org>.turso.io`. Secret. */
	TURSO_DATABASE_URL?: string;
	/** Turso auth token (`turso db tokens create <db>`). Secret. */
	TURSO_AUTH_TOKEN?: string;
	/** Fresh TTL (seconds) of the public-read edge cache; `0` disables it. Default 60. */
	API_CACHE_TTL?: string;
	/** `1` logs rows read per query and warns above 1,000 (development only). */
	DB_QUERY_LOG?: string;
	/**
	 * `1` prints verification codes to the console instead of emailing them.
	 * Local development only: ignored unless APP_URL is localhost.
	 */
	OTP_DEV_LOG?: string;
	/** Admin app origin used in links inside emails. Default `https://admin.pphat.me`. */
	ADMIN_APP_URL?: string;
	/**
	 * Resend API key (secret). When set, email goes through Resend's HTTP API:
	 * Cloudflare Workers can't reach Gmail over SMTP. Unset: SMTP (local dev).
	 */
	RESEND_API_KEY?: string;
	/** Sender for outgoing email, e.g. `PPhat <noreply@pphat.me>` (a Resend-verified domain). */
	EMAIL_FROM?: string;
	/** Where contact-form messages are delivered. Default: SMTP_USER. */
	CONTACT_TO?: string;
	/**
	 * Where the browser lands after OAuth sign-in, e.g.
	 * `https://admin.pphat.me/auth/callback`. Tokens are passed in the URL
	 * fragment. Unset: the callback returns JSON (API clients, tests).
	 */
	AUTH_REDIRECT_URL?: string;
	/**
	 * Extra allowed post-sign-in destinations, comma-separated full URLs
	 * (e.g. `https://pphat.me/auth/callback`). Clients pick one with
	 * `?return_to=` on the OAuth start endpoint; anything else falls back to
	 * AUTH_REDIRECT_URL.
	 */
	AUTH_REDIRECT_ALLOWLIST?: string;
	/**
	 * Custom domains for the notes app (Cloudflare for SaaS). All of the zone id,
	 * NOTES_DOMAIN_CF_TOKEN and the target must be set, otherwise adding a domain
	 * answers 503. The token needs Zone / SSL and Certificates: Edit and Zone /
	 * Workers Routes: Edit on that zone. Set it with `wrangler secret put NOTES_DOMAIN_CF_TOKEN`.
	 */
	NOTES_DOMAIN_ZONE_ID?: string;
	NOTES_DOMAIN_CF_TOKEN?: string;
	/** What users CNAME their domain to: the SaaS fallback origin, e.g. `custom.notes.pphat.me`. */
	NOTES_DOMAIN_TARGET?: string;
	/** Worker each domain's route points at. Default `notes-pphat-me`. */
	NOTES_DOMAIN_WORKER?: string;
}

interface Env extends __RateLimiterBindings, __ExtraSecrets {}
declare namespace Cloudflare {
	interface Env extends __RateLimiterBindings, __ExtraSecrets {}
}
