import { Res } from "../../shared/helpers/response";
import { parseListParams } from "../../shared/helpers/query";
import { LINK_CATEGORY_MAX, LINK_TITLE_MAX, LINK_URL_MAX, normalizeLinkUrl, type UpdateLinkDto } from "./links.interface";
import { LinkRepository } from "./links.repo";
import { LinkService } from "./links.service";

const service = (env: Env) => new LinkService(new LinkRepository(env.DB));

/**
 * @description Validate a link body. `url` is required on create.
 * @param { Record<string, unknown> } body Parsed JSON body
 * @param { boolean } isCreate Whether this is a create (vs. partial update)
 * @returns { UpdateLinkDto | Response } The DTO, or a 422 response
 */
function parseLinkBody(body: Record<string, unknown>, isCreate: boolean): UpdateLinkDto | Response {
	const { title, category, pinned } = body;
	let url: string | undefined;
	if (isCreate || body.url !== undefined) {
		const normalized = normalizeLinkUrl(body.url);
		if (!normalized) return Res.unprocessable(`url must be an http(s) URL of at most ${LINK_URL_MAX} characters`);
		url = normalized;
	}
	if (title !== undefined && (typeof title !== "string" || title.length > LINK_TITLE_MAX)) {
		return Res.unprocessable(`title must be a string of at most ${LINK_TITLE_MAX} characters`);
	}
	if (category !== undefined && (typeof category !== "string" || category.trim().length > LINK_CATEGORY_MAX)) {
		return Res.unprocessable(`category must be a string of at most ${LINK_CATEGORY_MAX} characters`);
	}
	if (pinned !== undefined && typeof pinned !== "boolean") {
		return Res.unprocessable("pinned must be a boolean");
	}
	return { url, title, category, pinned } as UpdateLinkDto;
}

function isDuplicate(err: unknown): boolean {
	return err instanceof Error && err.message.includes("UNIQUE constraint failed");
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
	const body = await request.json().catch(() => null);
	return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export class LinksController {
	/**
	 * @description List the caller's links.
	 * Query: page, limit (1-100), search, category (exact; empty = uncategorised), pinned=true|false
	 */
	static async list(request: Request, env: Env, userId: string): Promise<Response> {
		const { page, limit, search } = parseListParams(request.url);
		const sp = new URL(request.url).searchParams;
		const pinnedParam = sp.get("pinned");
		const pinned = pinnedParam === "true" ? true : pinnedParam === "false" ? false : undefined;
		const category = sp.has("category") ? (sp.get("category") ?? "").trim() : undefined;
		const result = await service(env).list(userId, { page, limit: limit === -1 ? 100 : limit, search, category, pinned });
		return Res.ok(result);
	}

	static async categories(_request: Request, env: Env, userId: string): Promise<Response> {
		return Res.ok({ data: await service(env).categories(userId) });
	}

	static async get(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const link = await service(env).get(userId, id);
		return link ? Res.ok(link) : Res.notFound("Link not found");
	}

	static async create(request: Request, env: Env, userId: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseLinkBody(body, true);
		if (dto instanceof Response) return dto;
		try {
			return Res.created(await service(env).create(userId, { ...dto, url: dto.url! }));
		} catch (err) {
			if (isDuplicate(err)) return Res.conflict("You already saved this link");
			throw err;
		}
	}

	static async update(request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const dto = parseLinkBody(body, false);
		if (dto instanceof Response) return dto;
		try {
			const link = await service(env).update(userId, id, dto);
			return link ? Res.ok(link) : Res.notFound("Link not found");
		} catch (err) {
			if (isDuplicate(err)) return Res.conflict("You already saved this link");
			throw err;
		}
	}

	static async delete(_request: Request, env: Env, userId: string, id: string): Promise<Response> {
		return (await service(env).delete(userId, id)) ? Res.noContent() : Res.notFound("Link not found");
	}
}
