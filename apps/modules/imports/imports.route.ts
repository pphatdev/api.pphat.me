import { Hono } from "hono";
import { authGuard } from "../../middlewares/auth.middleware";
import { ImportsController } from "./imports.controller";
import type { AppEnv } from "./imports.interface";

const app = new Hono<AppEnv>();

/**
 * @description Import notes, tasks, links and folder colours into my account, in one transaction
 * @method POST
 * ---------------------------------------
 * @param { Array } [notes] { title, content, pinned, createdAt, updatedAt } (max 200)
 * @param { Array } [tasks] { title, dueDate, done, doneAt, createdAt, updatedAt } (max 500)
 * @param { Array } [links] { url, title, category, pinned, createdAt, updatedAt } (max 500; saved URLs are skipped)
 * @param { Array } [folderColors] { name, color } (max 100; never overrides a colour I chose)
 */
app.post("/v1/api/import", authGuard, (c) => ImportsController.create(c.req.raw, c.env, c.get("user")!.sub));

export { app as importRoutes };
