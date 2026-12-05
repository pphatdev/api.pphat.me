import type { IImportRepository, ImportDto, ImportResult } from "./imports.interface";

export class ImportRepository implements IImportRepository {
	constructor(private readonly db: D1Database) { }

	/**
	 * @description Insert everything in one batch (one transaction): all of it lands, or none.
	 * Links whose URL the user already saved are skipped. A folder colour is only set for a
	 * category the user has links in, and never overrides a colour they already chose.
	 * @param { string } userId Owner
	 * @param { ImportDto } dto Validated import
	 * @returns { Promise<ImportResult> }
	 */
	async import(userId: string, dto: ImportDto): Promise<ImportResult> {
		const notes = dto.notes.map((n) =>
			this.db
				.prepare("INSERT INTO notes (id, user_id, title, content, pinned, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
				.bind(crypto.randomUUID(), userId, n.title, n.content, n.pinned ? 1 : 0, n.createdAt, n.updatedAt),
		);

		const tasks = dto.tasks.map((t) =>
			this.db
				.prepare(
					"INSERT INTO tasks (id, user_id, title, due_date, done, done_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
				)
				.bind(crypto.randomUUID(), userId, t.title, t.dueDate, t.done ? 1 : 0, t.doneAt, t.createdAt, t.updatedAt),
		);

		// The same URL twice in one import would otherwise count as a skip against itself.
		const seen = new Set<string>();
		const uniqueLinks = dto.links.filter((l) => !seen.has(l.url) && seen.add(l.url));
		const links = uniqueLinks.map((l) =>
			this.db
				.prepare(
					`INSERT INTO links (id, user_id, url, title, category, pinned, created_at, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(user_id, url) DO NOTHING`,
				)
				.bind(crypto.randomUUID(), userId, l.url, l.title, l.category, l.pinned ? 1 : 0, l.createdAt, l.updatedAt),
		);

		const now = new Date().toISOString();
		const colors = dto.folderColors.map((f) =>
			this.db
				.prepare(
					`INSERT INTO link_folder_colors (user_id, category, color, updated_at)
					 SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM links WHERE user_id = ?1 AND category = ?2)
					 ON CONFLICT(user_id, category) DO NOTHING`,
				)
				.bind(userId, f.name, f.color, now),
		);

		const results = await this.db.batch([...notes, ...tasks, ...links, ...colors]);
		const changed = (from: number, count: number) =>
			results.slice(from, from + count).reduce((n, r) => n + (r.meta.changes > 0 ? 1 : 0), 0);

		const linkStart = notes.length + tasks.length;
		const linksAdded = changed(linkStart, links.length);
		return {
			imported: {
				notes: notes.length,
				tasks: tasks.length,
				links: linksAdded,
				folderColors: changed(linkStart + links.length, colors.length),
			},
			skipped: { links: dto.links.length - linksAdded },
		};
	}
}
