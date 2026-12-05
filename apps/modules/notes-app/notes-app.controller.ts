import { Res } from "../../shared/helpers/response";
import { NotesAppRepository } from "./notes-app.repo";

export class NotesAppController {
	/**
	 * @description Admin: usage of the notes app, totals and per user. Counts only.
	 */
	static async stats(_request: Request, env: Env): Promise<Response> {
		return Res.ok(await new NotesAppRepository(env.DB).stats());
	}
}
