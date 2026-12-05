import { Res } from "../../shared/helpers/response";
import { TASK_TITLE_MAX, isCalendarDate, type TaskStatusFilter, type UpdateTaskDto } from "./tasks.interface";
import { TaskRepository } from "./tasks.repo";
import { TaskService } from "./tasks.service";

const service = (env: Env) => new TaskService(new TaskRepository(env.DB));
const STATUSES: readonly TaskStatusFilter[] = ["open", "done", "all"];

/**
 * @description Validate a task body. `due_date` is accepted as an alias of `dueDate`.
 * @param { Record<string, unknown> } body Parsed JSON body
 * @param { boolean } isCreate Whether this is a create (title required)
 * @returns { UpdateTaskDto | Response } The DTO, or a 422 response
 */
function parseTaskBody(body: Record<string, unknown>, isCreate: boolean): UpdateTaskDto | Response {
	const { title, done } = body;
	const dueDate = body.dueDate !== undefined ? body.dueDate : body.due_date;

	if (isCreate || title !== undefined) {
		if (typeof title !== "string" || !title.trim() || title.length > TASK_TITLE_MAX) {
			return Res.unprocessable(`title is required and must be at most ${TASK_TITLE_MAX} characters`);
		}
	}
	if (dueDate !== undefined && dueDate !== null && !isCalendarDate(dueDate)) {
		return Res.unprocessable("dueDate must be a YYYY-MM-DD date or null");
	}
	if (done !== undefined && typeof done !== "boolean") {
		return Res.unprocessable("done must be a boolean");
	}
	return { title: title as string | undefined, dueDate: dueDate as string | null | undefined, done };
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
	const body = await request.json().catch(() => null);
	return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export class TasksController {
	/**
	 * @description List the caller's tasks.
	 * Query: date=YYYY-MM-DD (day view), inbox=true, status=open|done|all (default all)
	 */
	static async list(request: Request, env: Env, userId: string): Promise<Response> {
		const sp = new URL(request.url).searchParams;
		const date = sp.get("date") ?? undefined;
		if (date !== undefined && !isCalendarDate(date)) return Res.unprocessable("date must be a YYYY-MM-DD date");
		const status = (sp.get("status") ?? "all") as TaskStatusFilter;
		if (!STATUSES.includes(status)) return Res.unprocessable("status must be open, done or all");

		const data = await service(env).list(userId, { date, inbox: sp.get("inbox") === "true", status });
		return Res.ok({ data });
	}

	static async get(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const task = await service(env).get(userId, id);
		return task ? Res.ok(task) : Res.notFound("Task not found");
	}

	static async create(request: Request, env: Env, userId: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseTaskBody(body, true);
		if (dto instanceof Response) return dto;
		return Res.created(await service(env).create(userId, { ...dto, title: dto.title! }));
	}

	static async update(request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseTaskBody(body, false);
		if (dto instanceof Response) return dto;
		const task = await service(env).update(userId, id, dto);
		return task ? Res.ok(task) : Res.notFound("Task not found");
	}

	static async delete(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		return (await service(env).delete(userId, id)) ? Res.noContent() : Res.notFound("Task not found");
	}
}
