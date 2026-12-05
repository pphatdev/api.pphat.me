import { Res } from "../../shared/helpers/response";
import { ImportValidationError, parseImportBody } from "./imports.interface";
import { ImportRepository } from "./imports.repo";

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
	const body = await request.json().catch(() => null);
	return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export class ImportsController {
	/**
	 * @description Import notes, tasks, links and folder colours into the caller's account.
	 * Body: { notes?, tasks?, links?, folderColors? } (see IMPORT_MAX for per-request caps).
	 */
	static async create(request: Request, env: Env, userId: string): Promise<Response> {
		const body = await readJsonObject(request);
		if (!body) return Res.badRequest("Invalid JSON body");
		try {
			const dto = parseImportBody(body);
			return Res.created(await new ImportRepository(env.DB).import(userId, dto));
		} catch (err) {
			if (err instanceof ImportValidationError) return Res.unprocessable(err.message);
			throw err;
		}
	}
}
