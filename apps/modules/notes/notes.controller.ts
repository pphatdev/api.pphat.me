import { Res } from "../../shared/helpers/response";
import { parseListParams } from "../../shared/helpers/query";
import { NOTE_CONTENT_MAX, NOTE_TITLE_MAX, type CreateNoteDto } from "./notes.interface";
import { NoteRepository } from "./notes.repo";
import { NoteService } from "./notes.service";

const service = (env: Env) => new NoteService(new NoteRepository(env.DB));

/**
 * @description Validate a note body. A new note needs a title or content.
 * @param { Record<string, unknown> } body Parsed JSON body
 * @param { boolean } isCreate Whether this is a create (vs. partial update)
 * @returns { CreateNoteDto | Response } The DTO, or a 422 response
 */
function parseNoteBody(body: Record<string, unknown>, isCreate: boolean): CreateNoteDto | Response {
	const { title, content, pinned } = body;
	if (title !== undefined && (typeof title !== "string" || title.length > NOTE_TITLE_MAX)) {
		return Res.unprocessable(`title must be a string of at most ${NOTE_TITLE_MAX} characters`);
	}
	if (content !== undefined && (typeof content !== "string" || content.length > NOTE_CONTENT_MAX)) {
		return Res.unprocessable(`content must be a string of at most ${NOTE_CONTENT_MAX} characters`);
	}
	if (pinned !== undefined && typeof pinned !== "boolean") {
		return Res.unprocessable("pinned must be a boolean");
	}
	if (isCreate && !(typeof title === "string" && title.trim()) && !(typeof content === "string" && content.trim())) {
		return Res.unprocessable("A note needs a title or content");
	}
	return { title, content, pinned } as CreateNoteDto;
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
	const body = await request.json().catch(() => null);
	return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export class NotesController {
	/**
	 * @description List the caller's notes.
	 * Query: page, limit (1-100), search, pinned=true|false
	 */
	static async list(request: Request, env: Env, userId: string): Promise<Response> {
		const { page, limit, search } = parseListParams(request.url);
		const pinnedParam = new URL(request.url).searchParams.get("pinned");
		const pinned = pinnedParam === "true" ? true : pinnedParam === "false" ? false : undefined;
		// limit=-1 ("all") is not offered for notes: content can be large.
		const result = await service(env).list(userId, { page, limit: limit === -1 ? 100 : limit, search, pinned });
		return Res.ok(result);
	}

	static async get(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const note = await service(env).get(userId, id);
		return note ? Res.ok(note) : Res.notFound("Note not found");
	}

	static async create(request: Request, env: Env, userId: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseNoteBody(body, true);
		if (dto instanceof Response) return dto;
		return Res.created(await service(env).create(userId, dto));
	}

	static async update(request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseNoteBody(body, false);
		if (dto instanceof Response) return dto;
		const note = await service(env).update(userId, id, dto);
		return note ? Res.ok(note) : Res.notFound("Note not found");
	}

	static async delete(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		return (await service(env).delete(userId, id)) ? Res.noContent() : Res.notFound("Note not found");
	}
}
