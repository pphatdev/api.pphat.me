import type { CustomHostnameState, INotesDomainRepository, NotesDomainRow } from "./notes-domain.interface";

const now = () => new Date().toISOString();

export class NotesDomainRepository implements INotesDomainRepository {
	constructor(private readonly db: D1Database) { }

	async findByUser(userId: string): Promise<NotesDomainRow | null> {
		return this.db.prepare("SELECT * FROM notes_domains WHERE user_id = ?1").bind(userId).first<NotesDomainRow>();
	}

	async findByHostname(hostname: string): Promise<NotesDomainRow | null> {
		return this.db.prepare("SELECT * FROM notes_domains WHERE hostname = ?1").bind(hostname).first<NotesDomainRow>();
	}

	async insert(userId: string, hostname: string): Promise<boolean> {
		const t = now();
		const res = await this.db
			.prepare("INSERT OR IGNORE INTO notes_domains (user_id, hostname, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)")
			.bind(userId, hostname, t)
			.run();
		return (res.meta.changes ?? 0) > 0;
	}

	async saveCloudflare(userId: string, ids: { hostnameId: string; routeId: string | null }, state: CustomHostnameState): Promise<void> {
		await this.db
			.prepare("UPDATE notes_domains SET cf_hostname_id = ?2, cf_route_id = ?3, updated_at = ?4 WHERE user_id = ?1")
			.bind(userId, ids.hostnameId, ids.routeId, now())
			.run();
		await this.saveState(userId, state);
	}

	async saveState(userId: string, state: CustomHostnameState): Promise<void> {
		const t = now();
		await this.db
			.prepare(
				`UPDATE notes_domains SET hostname_status = ?2, ssl_status = ?3, ownership_name = ?4, ownership_value = ?5,
				errors = ?6, checked_at = ?7, updated_at = ?7 WHERE user_id = ?1`,
			)
			.bind(userId, state.hostnameStatus, state.sslStatus, state.ownership?.name ?? null, state.ownership?.value ?? null, JSON.stringify(state.errors), t)
			.run();
	}

	async remove(userId: string): Promise<void> {
		await this.db.prepare("DELETE FROM notes_domains WHERE user_id = ?1").bind(userId).run();
	}
}
