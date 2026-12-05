import { TASK_LIST_MAX, type CreateTaskDto, type ITaskRepository, type Task, type TaskListParams, type TaskRow, type UpdateTaskDto } from "./tasks.interface";

const COLUMNS = "id, user_id, title, due_date, done, done_at, created_at, updated_at";

export class TaskRepository implements ITaskRepository {
	constructor(private readonly db: D1Database) { }

	/**
	 * @description List the user's tasks. Open first, then by due date (inbox last), then oldest first.
	 * @param { string } userId Owner
	 * @param { TaskListParams } params Day view, inbox and status filters
	 * @returns { Promise<Task[]> }
	 */
	async findAll(userId: string, params: TaskListParams): Promise<Task[]> {
		const conditions = ["user_id = ?1"];
		const bindings: unknown[] = [userId];

		if (params.date) {
			bindings.push(params.date);
			const i = bindings.length;
			conditions.push(`(due_date = ?${i} OR (done = 0 AND due_date < ?${i}))`);
		} else if (params.inbox) {
			conditions.push("due_date IS NULL");
		}
		if (params.status !== "all") conditions.push(`done = ${params.status === "done" ? 1 : 0}`);

		const rows = await this.db
			.prepare(
				`SELECT ${COLUMNS} FROM tasks WHERE ${conditions.join(" AND ")}
				 ORDER BY done ASC, due_date IS NULL, due_date ASC, created_at ASC
				 LIMIT ${TASK_LIST_MAX}`,
			)
			.bind(...bindings)
			.all<TaskRow>();

		return (rows.results ?? []).map((row) => mapRow(row, params.date));
	}

	async findById(userId: string, id: string): Promise<Task | null> {
		const row = await this.db
			.prepare(`SELECT ${COLUMNS} FROM tasks WHERE id = ?1 AND user_id = ?2`)
			.bind(id, userId)
			.first<TaskRow>();
		return row ? mapRow(row) : null;
	}

	async create(userId: string, dto: CreateTaskDto): Promise<Task> {
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		const done = dto.done === true;
		await this.db
			.prepare(
				"INSERT INTO tasks (id, user_id, title, due_date, done, done_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
			)
			.bind(id, userId, dto.title.trim(), dto.dueDate ?? null, done ? 1 : 0, done ? now : null, now)
			.run();
		return (await this.findById(userId, id))!;
	}

	async update(userId: string, id: string, dto: UpdateTaskDto): Promise<Task | null> {
		const now = new Date().toISOString();
		const fields: string[] = [];
		const values: unknown[] = [];

		if (dto.title !== undefined) {
			values.push(dto.title.trim());
			fields.push(`title = ?${values.length}`);
		}
		if (dto.dueDate !== undefined) {
			values.push(dto.dueDate);
			fields.push(`due_date = ?${values.length}`);
		}
		if (dto.done !== undefined) {
			values.push(dto.done ? 1 : 0);
			fields.push(`done = ?${values.length}`);
			// Keep the original completion time when a done task is re-saved as done.
			values.push(dto.done ? now : null);
			fields.push(dto.done ? `done_at = COALESCE(done_at, ?${values.length})` : `done_at = ?${values.length}`);
		}
		if (fields.length === 0) return this.findById(userId, id);

		values.push(now);
		fields.push(`updated_at = ?${values.length}`);
		values.push(id, userId);

		const result = await this.db
			.prepare(`UPDATE tasks SET ${fields.join(", ")} WHERE id = ?${values.length - 1} AND user_id = ?${values.length}`)
			.bind(...values)
			.run();
		if (result.meta.changes === 0) return null;
		return this.findById(userId, id);
	}

	async delete(userId: string, id: string): Promise<boolean> {
		const result = await this.db.prepare("DELETE FROM tasks WHERE id = ?1 AND user_id = ?2").bind(id, userId).run();
		return result.meta.changes > 0;
	}
}

function mapRow(row: TaskRow, viewDate?: string): Task {
	const done = row.done === 1;
	return {
		id: row.id,
		title: row.title,
		dueDate: row.due_date,
		done,
		doneAt: row.done_at,
		overdue: Boolean(viewDate && !done && row.due_date && row.due_date < viewDate),
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}
