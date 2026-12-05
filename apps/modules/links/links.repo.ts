import type { PaginatedResult } from "../../shared/interfaces";
import type { CreateLinkDto, ILinkRepository, Link, LinkCategory, LinkListParams, LinkRow, UpdateLinkDto } from "./links.interface";

const COLUMNS = "id, user_id, url, title, category, pinned, created_at, updated_at";

export class LinkRepository implements ILinkRepository {
	constructor(private readonly db: D1Database) { }

	/**
	 * @description List the user's links, pinned first then newest added (editing doesn't reorder).
	 * @param { string } userId Owner
	 * @param { LinkListParams } params Pagination, search, category and pinned filters
	 * @returns { Promise<PaginatedResult<Link>> }
	 */
	async findAll(userId: string, params: LinkListParams): Promise<PaginatedResult<Link>> {
		const { page, limit, search, category, pinned } = params;
		const conditions = ["user_id = ?1"];
		const bindings: unknown[] = [userId];

		if (search) {
			bindings.push(`%${search}%`);
			const i = bindings.length;
			conditions.push(`(title LIKE ?${i} OR url LIKE ?${i} OR category LIKE ?${i})`);
		}
		if (category !== undefined) {
			bindings.push(category);
			conditions.push(`category = ?${bindings.length}`);
		}
		if (pinned !== undefined) {
			bindings.push(pinned ? 1 : 0);
			conditions.push(`pinned = ?${bindings.length}`);
		}

		const where = `WHERE ${conditions.join(" AND ")}`;
		const offset = (page - 1) * limit;
		const [rows, count] = await Promise.all([
			this.db
				.prepare(`SELECT ${COLUMNS} FROM links ${where} ORDER BY pinned DESC, created_at DESC, id DESC LIMIT ?${bindings.length + 1} OFFSET ?${bindings.length + 2}`)
				.bind(...bindings, limit, offset)
				.all<LinkRow>(),
			this.db.prepare(`SELECT COUNT(*) AS count FROM links ${where}`).bind(...bindings).first<{ count: number }>(),
		]);

		const total = count?.count ?? 0;
		return {
			data: (rows.results ?? []).map(mapRow),
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		};
	}

	async findById(userId: string, id: string): Promise<Link | null> {
		const row = await this.db
			.prepare(`SELECT ${COLUMNS} FROM links WHERE id = ?1 AND user_id = ?2`)
			.bind(id, userId)
			.first<LinkRow>();
		return row ? mapRow(row) : null;
	}

	/**
	 * @description The user's non-empty categories with link counts, alphabetical.
	 */
	async categories(userId: string): Promise<LinkCategory[]> {
		const rows = await this.db
			.prepare("SELECT category AS name, COUNT(*) AS count FROM links WHERE user_id = ?1 AND category <> '' GROUP BY category ORDER BY category COLLATE NOCASE")
			.bind(userId)
			.all<LinkCategory>();
		return rows.results ?? [];
	}

	async create(userId: string, dto: CreateLinkDto): Promise<Link> {
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		await this.db
			.prepare(
				"INSERT INTO links (id, user_id, url, title, category, pinned, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
			)
			.bind(id, userId, dto.url, dto.title?.trim() ?? "", dto.category?.trim() ?? "", dto.pinned ? 1 : 0, now)
			.run();
		return (await this.findById(userId, id))!;
	}

	async update(userId: string, id: string, dto: UpdateLinkDto): Promise<Link | null> {
		const fields: string[] = [];
		const values: unknown[] = [];

		if (dto.url !== undefined) {
			values.push(dto.url);
			fields.push(`url = ?${values.length}`);
		}
		if (dto.title !== undefined) {
			values.push(dto.title.trim());
			fields.push(`title = ?${values.length}`);
		}
		if (dto.category !== undefined) {
			values.push(dto.category.trim());
			fields.push(`category = ?${values.length}`);
		}
		if (dto.pinned !== undefined) {
			values.push(dto.pinned ? 1 : 0);
			fields.push(`pinned = ?${values.length}`);
		}
		if (fields.length === 0) return this.findById(userId, id);

		values.push(new Date().toISOString());
		fields.push(`updated_at = ?${values.length}`);
		values.push(id, userId);

		const result = await this.db
			.prepare(`UPDATE links SET ${fields.join(", ")} WHERE id = ?${values.length - 1} AND user_id = ?${values.length}`)
			.bind(...values)
			.run();
		if (result.meta.changes === 0) return null;
		return this.findById(userId, id);
	}

	async delete(userId: string, id: string): Promise<boolean> {
		const result = await this.db.prepare("DELETE FROM links WHERE id = ?1 AND user_id = ?2").bind(id, userId).run();
		return result.meta.changes > 0;
	}
}

function mapRow(row: LinkRow): Link {
	return {
		id: row.id,
		url: row.url,
		title: row.title,
		category: row.category,
		pinned: row.pinned === 1,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}
