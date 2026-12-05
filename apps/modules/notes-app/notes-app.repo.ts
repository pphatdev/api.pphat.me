import { USAGE_LIMIT, type NotesAppStats, type NotesAppTotals, type NotesAppUserUsage } from "./notes-app.interface";

/** Aggregates only: this repository never selects note, task or link content. */
export class NotesAppRepository {
	constructor(private readonly db: D1Database) { }

	async stats(): Promise<NotesAppStats> {
		const totals = await this.db
			.prepare(
				`SELECT
					(SELECT COUNT(*) FROM notes) AS notes,
					(SELECT COUNT(*) FROM tasks) AS tasks,
					(SELECT COUNT(*) FROM tasks WHERE done = 0) AS openTasks,
					(SELECT COUNT(*) FROM links) AS links,
					(SELECT COUNT(*) FROM (SELECT DISTINCT user_id, category FROM links WHERE category <> '')) AS folders,
					(SELECT COUNT(*) FROM (
						SELECT user_id FROM notes UNION SELECT user_id FROM tasks UNION SELECT user_id FROM links
					)) AS activeUsers`,
			)
			.first<NotesAppTotals>();

		const rows = await this.db
			.prepare(
				`WITH activity AS (
					SELECT user_id, COUNT(*) AS notes, 0 AS tasks, 0 AS open_tasks, 0 AS links, MAX(updated_at) AS last_at
						FROM notes GROUP BY user_id
					UNION ALL
					SELECT user_id, 0, COUNT(*), SUM(CASE WHEN done = 0 THEN 1 ELSE 0 END), 0, MAX(updated_at)
						FROM tasks GROUP BY user_id
					UNION ALL
					SELECT user_id, 0, 0, 0, COUNT(*), MAX(updated_at)
						FROM links GROUP BY user_id
				)
				SELECT u.id AS id, u.name AS name, u.email AS email, u.provider AS provider,
					SUM(a.notes) AS notes, SUM(a.tasks) AS tasks, SUM(a.open_tasks) AS openTasks, SUM(a.links) AS links,
					MAX(a.last_at) AS lastActiveAt
				FROM activity a
				JOIN users u ON u.id = a.user_id
				GROUP BY u.id
				ORDER BY lastActiveAt DESC, u.id
				LIMIT ?1`,
			)
			.bind(USAGE_LIMIT)
			.all<NotesAppUserUsage>();

		return {
			totals: {
				activeUsers: totals?.activeUsers ?? 0,
				notes: totals?.notes ?? 0,
				tasks: totals?.tasks ?? 0,
				openTasks: totals?.openTasks ?? 0,
				links: totals?.links ?? 0,
				folders: totals?.folders ?? 0,
			},
			users: (rows.results ?? []).map((r) => ({
				id: r.id,
				name: r.name ?? "",
				email: r.email ?? "",
				provider: r.provider,
				notes: Number(r.notes),
				tasks: Number(r.tasks),
				openTasks: Number(r.openTasks),
				links: Number(r.links),
				lastActiveAt: r.lastActiveAt,
			})),
		};
	}
}
