import type { JwtPayload } from "../auth/auth.interface";

export const TASK_TITLE_MAX = 500;
/** Hard cap on rows a single list call returns; a daily list never gets close. */
export const TASK_LIST_MAX = 500;

/** Public task shape. */
export interface Task {
	id: string;
	title: string;
	/** Local calendar day (YYYY-MM-DD), or null for the inbox. */
	dueDate: string | null;
	done: boolean;
	doneAt: string | null;
	/** Only set on a day view: open and planned for an earlier day. */
	overdue: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface TaskRow {
	id: string;
	user_id: string;
	title: string;
	due_date: string | null;
	done: number;
	done_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface CreateTaskDto {
	title: string;
	dueDate?: string | null;
	done?: boolean;
}

export type UpdateTaskDto = Partial<CreateTaskDto>;

export type TaskStatusFilter = "open" | "done" | "all";

export interface TaskListParams {
	/** Day view: due that day + open tasks carried over from earlier days. */
	date?: string;
	/** Only tasks without a due date. Ignored when `date` is set. */
	inbox?: boolean;
	status: TaskStatusFilter;
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		user?: JwtPayload;
	};
};

export interface ITaskRepository {
	findAll(userId: string, params: TaskListParams): Promise<Task[]>;
	findById(userId: string, id: string): Promise<Task | null>;
	create(userId: string, dto: CreateTaskDto): Promise<Task>;
	update(userId: string, id: string, dto: UpdateTaskDto): Promise<Task | null>;
	delete(userId: string, id: string): Promise<boolean>;
}

/**
 * @description True for a real calendar day written as YYYY-MM-DD.
 * @param { unknown } value Candidate value
 * @returns { boolean }
 */
export function isCalendarDate(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const d = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
