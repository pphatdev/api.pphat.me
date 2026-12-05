import { Res } from "../../shared/helpers/response";
import { parseListParams } from "../../shared/helpers/query";
import { FOLDER_COLORS, type FolderColor, LINK_CATEGORY_MAX, LINK_ICON_MAX_BYTES, LINK_TITLE_MAX, LINK_URL_MAX, normalizeLinkUrl, sniffIconMime, type LinkIconChoice, type UpdateLinkDto } from "./links.interface";
import { IconStoreError, githubIconStore, iconStoreConfig } from "./icon-store";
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
	let icon: LinkIconChoice | undefined;
	if (body.icon !== undefined) {
		const parsed = parseIconChoice(body.icon);
		if (!parsed) return Res.unprocessable('icon must be {"kind":"auto"} or {"kind":"tech","techId":<id>}; upload with PUT /links/:id/icon');
		icon = parsed;
	}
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
	return { url, title, category, pinned, icon } as UpdateLinkDto;
}

function parseIconChoice(value: unknown): LinkIconChoice | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const { kind, techId } = value as Record<string, unknown>;
	if (kind === "auto") return { kind: "auto" };
	if (kind === "tech" && typeof techId === "number" && Number.isSafeInteger(techId) && techId > 0) return { kind: "tech", techId };
	return null;
}

/** Read at most `max` bytes of the body; null when it is larger. */
async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
	const declared = Number(request.headers.get("content-length"));
	if (Number.isFinite(declared) && declared > max) return null;
	if (!request.body) return new Uint8Array();
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > max) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return out;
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

	/**
	 * @description Update a folder. Body: { name, color?, pinned? } with at least one of
	 * color (a palette key, or null for the default) and pinned (boolean). 404 when the user
	 * has no links in that category.
	 */
	static async updateFolder(request: Request, env: Env, userId: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		const name = typeof body.name === "string" ? body.name.trim() : "";
		if (!name || name.length > LINK_CATEGORY_MAX) return Res.unprocessable(`name must be a category of at most ${LINK_CATEGORY_MAX} characters`);
		const hasColor = "color" in body;
		const hasPinned = "pinned" in body;
		if (!hasColor && !hasPinned) return Res.unprocessable("Provide color and/or pinned");
		const color = body.color;
		if (hasColor && color !== null && !(FOLDER_COLORS as readonly unknown[]).includes(color)) {
			return Res.unprocessable(`color must be null or one of: ${FOLDER_COLORS.join(", ")}`);
		}
		if (hasPinned && typeof body.pinned !== "boolean") return Res.unprocessable("pinned must be a boolean");
		const svc = service(env);
		if (hasColor && !(await svc.setFolderColor(userId, name, color as FolderColor | null))) return Res.notFound("No links in that category");
		if (hasPinned && !(await svc.setFolderPinned(userId, name, body.pinned as boolean))) return Res.notFound("No links in that category");
		return Res.ok({ data: await svc.categories(userId) });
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
		if (dto.icon?.kind === "tech" && !(await service(env).techExists(dto.icon.techId))) return Res.unprocessable("Unknown tech stack");
		try {
			const svc = service(env);
			const link = await svc.create(userId, { ...dto, url: dto.url! });
			return Res.created(dto.icon ? ((await svc.update(userId, link.id, { icon: dto.icon })) ?? link) : link);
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
		if (dto.icon?.kind === "tech" && !(await service(env).techExists(dto.icon.techId))) return Res.unprocessable("Unknown tech stack");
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

	/**
	 * @description Upload a custom icon (raw image body). The type is detected from the bytes:
	 * PNG, JPEG, GIF, WebP or ICO, at most 64 KB. SVG is refused (it can carry script).
	 * The image is committed to the GitHub assets repo; the link stores its public URL.
	 */
	static async putIcon(request: Request, env: Env, userId: string, id: string): Promise<Response> {
		const bytes = await readCapped(request, LINK_ICON_MAX_BYTES);
		if (!bytes) return Res.payloadTooLarge(`Icon must be at most ${LINK_ICON_MAX_BYTES / 1024} KB`);
		const mime = sniffIconMime(bytes);
		if (!mime) return Res.unprocessable("Icon must be a PNG, JPEG, GIF, WebP or ICO image");

		const svc = service(env);
		if (!(await svc.get(userId, id))) return Res.notFound("Link not found");
		const config = iconStoreConfig(env);
		if (!config) return new Response(JSON.stringify({ error: "Icon uploads aren't configured" }), { status: 503, headers: { "Content-Type": "application/json" } });

		let url: string;
		try {
			url = await githubIconStore(config).put(bytes, mime);
		} catch (err) {
			if (err instanceof IconStoreError) {
				return new Response(JSON.stringify({ error: "Couldn't store the icon, try again" }), { status: 502, headers: { "Content-Type": "application/json" } });
			}
			throw err;
		}
		if (!(await svc.setUploadedIcon(userId, id, url))) return Res.notFound("Link not found");
		return Res.ok((await svc.get(userId, id))!);
	}
}
