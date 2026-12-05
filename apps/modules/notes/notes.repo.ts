import type { PaginatedResult } from "../../shared/interfaces";
import type { CreateNoteDto, INoteRepository, Note, NoteListParams, NoteRow, UpdateNoteDto } from "./notes.interface";

const COLUMNS = "id, user_id, title, content, pinned, created_at, updated_at";

export class NoteRepository implements INoteRepository {
	constructor(private readonly db: D1Database) { }

	/**
	 * @description List the user's notes, pinned first then most recently edited.
	 * @param { string } userId Owner
	 * @param { NoteListParams } params Pagination, search and pinned filter
	 * @returns { Promise<PaginatedResult<Note>> }
	 */
	async findAll(userId: string, params: NoteListParams): Promise<PaginatedResult<Note>> {
		const { page, limit, search, pinned } = params;
		const conditions = ["user_id = ?1"];
		const bindings: unknown[] = [userId];

		if (search) {
			bindings.push(`%${search}%`);
			const i = bindings.length;
			conditions.push(`(title LIKE ?${i} OR content LIKE ?${i})`);
		}
		if (pinned !== undefined) {
			bindings.push(pinned ? 1 : 0);
			conditions.push(`pinned = ?${bindings.length}`);
		}

		const where = `WHERE ${conditions.join(" AND ")}`;
		const offset = (page - 1) * limit;
		const [rows, count] = await Promise.all([
			this.db
				.prepare(`SELECT ${COLUMNS} FROM notes ${where} ORDER BY pinned DESC, updated_at DESC LIMIT ?${bindings.length + 1} OFFSET ?${bindings.length + 2}`)
				.bind(...bindings, limit, offset)
				.all<NoteRow>(),
			this.db.prepare(`SELECT COUNT(*) AS count FROM notes ${where}`).bind(...bindings).first<{ count: number }>(),
		]);

		const total = count?.count ?? 0;
		return {
			data: (rows.results ?? []).map(mapRow),
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		};
	}

	async findById(userId: string, id: string): Promise<Note | null> {
		const row = await this.db
			.prepare(`SELECT ${COLUMNS} FROM notes WHERE id = ?1 AND user_id = ?2`)
			.bind(id, userId)
			.first<NoteRow>();
		return row ? mapRow(row) : null;
	}

	async create(userId: string, dto: CreateNoteDto): Promise<Note> {
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		await this.db
			.prepare("INSERT INTO notes (id, user_id, title, content, pinned, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)")
			.bind(id, userId, dto.title?.trim() ?? "", dto.content ?? "", dto.pinned ? 1 : 0, now)
			.run();
		return (await this.findById(userId, id))!;
	}

	async update(userId: string, id: string, dto: UpdateNoteDto): Promise<Note | null> {
		const fields: string[] = [];
		const values: unknown[] = [];

		if (dto.title !== undefined) {
			values.push(dto.title.trim());
			fields.push(`title = ?${values.length}`);
		}
		if (dto.content !== undefined) {
			values.push(dto.content);
			fields.push(`content = ?${values.length}`);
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
			.prepare(`UPDATE notes SET ${fields.join(", ")} WHERE id = ?${values.length - 1} AND user_id = ?${values.length}`)
			.bind(...values)
			.run();
		if (result.meta.changes === 0) return null;
		return this.findById(userId, id);
	}

	async delete(userId: string, id: string): Promise<boolean> {
		const result = await this.db.prepare("DELETE FROM notes WHERE id = ?1 AND user_id = ?2").bind(id, userId).run();
		return result.meta.changes > 0;
	}
}

function mapRow(row: NoteRow): Note {
	return {
		id: row.id,
		title: row.title,
		content: row.content,
		pinned: row.pinned === 1,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}
