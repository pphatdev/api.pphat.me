import type { PaginatedResult } from "../../shared/interfaces";
import type { CreateLinkDto, FolderColor, ILinkRepository, Link, LinkCategory, LinkListParams, LinkRow, UpdateLinkDto } from "./links.interface";

// Links plus what the client needs to draw the icon.
const SELECT = `SELECT l.id, l.user_id, l.url, l.title, l.category, l.pinned, l.created_at, l.updated_at,
	l.icon_kind, l.icon_tech_id, l.icon_url, t.name AS tech_name, t.logo_url AS tech_logo_url
	FROM links l
	LEFT JOIN tech_stacks t ON t.id = l.icon_tech_id`;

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
		const conditions = ["l.user_id = ?1"];
		const bindings: unknown[] = [userId];

		if (search) {
			bindings.push(`%${search}%`);
			const i = bindings.length;
			conditions.push(`(l.title LIKE ?${i} OR l.url LIKE ?${i} OR l.category LIKE ?${i})`);
		}
		if (category !== undefined) {
			bindings.push(category);
			conditions.push(`l.category = ?${bindings.length}`);
		}
		if (pinned !== undefined) {
			bindings.push(pinned ? 1 : 0);
			conditions.push(`l.pinned = ?${bindings.length}`);
		}

		const where = `WHERE ${conditions.join(" AND ")}`;
		const offset = (page - 1) * limit;
		const [rows, count] = await Promise.all([
			this.db
				.prepare(`${SELECT} ${where} ORDER BY l.pinned DESC, l.created_at DESC, l.id DESC LIMIT ?${bindings.length + 1} OFFSET ?${bindings.length + 2}`)
				.bind(...bindings, limit, offset)
				.all<LinkRow>(),
			this.db.prepare(`SELECT COUNT(*) AS count FROM links l ${where}`).bind(...bindings).first<{ count: number }>(),
		]);

		const total = count?.count ?? 0;
		return {
			data: (rows.results ?? []).map(mapRow),
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		};
	}

	async findById(userId: string, id: string): Promise<Link | null> {
		const row = await this.db
			.prepare(`${SELECT} WHERE l.id = ?1 AND l.user_id = ?2`)
			.bind(id, userId)
			.first<LinkRow>();
		return row ? mapRow(row) : null;
	}

	/**
	 * @description The user's non-empty categories with link counts, colours and pins, alphabetical.
	 */
	async categories(userId: string): Promise<LinkCategory[]> {
		const rows = await this.db
			.prepare(
				`SELECT l.category AS name, COUNT(*) AS count, c.color AS color, p.category IS NOT NULL AS pinned
				FROM links l
				LEFT JOIN link_folder_colors c ON c.user_id = l.user_id AND c.category = l.category
				LEFT JOIN link_folder_pins p ON p.user_id = l.user_id AND p.category = l.category
				WHERE l.user_id = ?1 AND l.category <> ''
				GROUP BY l.category
				ORDER BY l.category COLLATE NOCASE`,
			)
			.bind(userId)
			.all<Omit<LinkCategory, "pinned"> & { pinned: number }>();
		return (rows.results ?? []).map((r) => ({ name: r.name, count: r.count, color: r.color ?? null, pinned: r.pinned === 1 }));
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
		if (dto.icon !== undefined) {
			values.push(dto.icon.kind);
			fields.push(`icon_kind = ?${values.length}`);
			values.push(dto.icon.kind === "tech" ? dto.icon.techId : null);
			fields.push(`icon_tech_id = ?${values.length}`);
			fields.push("icon_url = NULL");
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

	async techExists(techId: number): Promise<boolean> {
		return (await this.db.prepare("SELECT 1 AS ok FROM tech_stacks WHERE id = ?1 AND status = 1").bind(techId).first()) !== null;
	}

	private async hasCategory(userId: string, category: string): Promise<boolean> {
		return (await this.db.prepare("SELECT 1 AS ok FROM links WHERE user_id = ?1 AND category = ?2 LIMIT 1").bind(userId, category).first()) !== null;
	}

	async setFolderPinned(userId: string, category: string, pinned: boolean): Promise<boolean> {
		if (!(await this.hasCategory(userId, category))) return false;
		if (pinned) {
			await this.db
				.prepare("INSERT INTO link_folder_pins (user_id, category, pinned_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id, category) DO NOTHING")
				.bind(userId, category, new Date().toISOString())
				.run();
		} else {
			await this.db.prepare("DELETE FROM link_folder_pins WHERE user_id = ?1 AND category = ?2").bind(userId, category).run();
		}
		return true;
	}

	async setFolderColor(userId: string, category: string, color: FolderColor | null): Promise<boolean> {
		if (!(await this.hasCategory(userId, category))) return false;
		if (color === null) {
			// Reset to the default colour: the row only stores overrides.
			await this.db.prepare("DELETE FROM link_folder_colors WHERE user_id = ?1 AND category = ?2").bind(userId, category).run();
		} else {
			await this.db
				.prepare(
					"INSERT INTO link_folder_colors (user_id, category, color, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id, category) DO UPDATE SET color = excluded.color, updated_at = excluded.updated_at",
				)
				.bind(userId, category, color, new Date().toISOString())
				.run();
		}
		return true;
	}

	async setUploadedIcon(userId: string, id: string, url: string): Promise<boolean> {
		const result = await this.db
			.prepare("UPDATE links SET icon_kind = 'upload', icon_tech_id = NULL, icon_url = ?1, updated_at = ?2 WHERE id = ?3 AND user_id = ?4")
			.bind(url, new Date().toISOString(), id, userId)
			.run();
		return result.meta.changes > 0;
	}
}


function mapIcon(row: LinkRow): Link["icon"] {
	if (row.icon_kind === "tech" && row.icon_tech_id !== null && row.tech_logo_url) {
		return { kind: "tech", techId: row.icon_tech_id, name: row.tech_name ?? "", logoUrl: row.tech_logo_url };
	}
	if (row.icon_kind === "upload" && row.icon_url) return { kind: "upload", url: row.icon_url };
	// Tech stack removed, or no upload URL: fall back to the site's own icon.
	return { kind: "auto" };
}

function mapRow(row: LinkRow): Link {
	return {
		id: row.id,
		url: row.url,
		title: row.title,
		category: row.category,
		pinned: row.pinned === 1,
		icon: mapIcon(row),
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}
