import { Hono } from 'hono';
import { authGuard, requireAdmin } from '../../middlewares/auth.middleware';
import { NotesAppController } from './notes-app.controller';
import type { AppEnv } from './notes-app.interface';

const app = new Hono<AppEnv>();

/**
 * @description Notes app usage (admin-only): totals and the 100 most recently active users,
 * with note, task, open task and link counts. Never returns note, task or link content.
 * @method GET
 */
app.get('/v1/api/notes-app/stats', authGuard, requireAdmin, (c) => NotesAppController.stats(c.req.raw, c.env));

export { app as notesAppRoutes };
