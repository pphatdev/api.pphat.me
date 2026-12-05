import { Hono } from 'hono';
import { authGuard } from '../../middlewares/auth.middleware';
import { TasksController } from './tasks.controller';
import type { AppEnv } from './tasks.interface';

const app = new Hono<AppEnv>();

// Every tasks route is private to the signed-in user (admins included).

/**
 * @description List my tasks
 * @method GET
 * ---------------------------------------
 * @param { String } date YYYY-MM-DD day view: due that day + open tasks carried over (flagged `overdue`)
 * @param { Boolean } inbox Only tasks without a due date (ignored with `date`)
 * @param { String } status open | done | all (default all)
 */
app.get('/v1/api/tasks', authGuard, (c) => TasksController.list(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Create a task
 * @method POST
 * ---------------------------------------
 * @param { String } title Required, max 500 chars
 * @param { String } [dueDate] YYYY-MM-DD or null (also `due_date`)
 * @param { Boolean } [done]
 */
app.post('/v1/api/tasks', authGuard, (c) => TasksController.create(c.req.raw, c.env, c.get('user')!.sub));

/** @description Get one of my tasks @method GET */
app.get('/v1/api/tasks/:id', authGuard, (c) => TasksController.get(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Update one of my tasks (partial) @method PATCH, PUT */
app.patch('/v1/api/tasks/:id', authGuard, (c) => TasksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));
app.put('/v1/api/tasks/:id', authGuard, (c) => TasksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Delete one of my tasks @method DELETE */
app.delete('/v1/api/tasks/:id', authGuard, (c) => TasksController.delete(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

export { app as taskRoutes };
