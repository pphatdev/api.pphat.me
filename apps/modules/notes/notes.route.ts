import { Hono } from 'hono';
import { authGuard } from '../../middlewares/auth.middleware';
import { NotesController } from './notes.controller';
import type { AppEnv } from './notes.interface';

const app = new Hono<AppEnv>();

// Every notes route is private to the signed-in user (admins included).

/**
 * @description List my notes, pinned first then most recently edited
 * @method GET
 * ---------------------------------------
 * @param { Number } page
 * @param { Number } limit 1-100
 * @param { String } search Matches title or content
 * @param { Boolean } pinned Filter by pinned state
 */
app.get('/v1/api/notes', authGuard, (c) => NotesController.list(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Create a note
 * @method POST
 * ---------------------------------------
 * @param { String } [title] Max 200 chars
 * @param { String } [content] Markdown, max 50,000 chars (title or content required)
 * @param { Boolean } [pinned]
 */
app.post('/v1/api/notes', authGuard, (c) => NotesController.create(c.req.raw, c.env, c.get('user')!.sub));

/** @description Get one of my notes @method GET */
app.get('/v1/api/notes/:id', authGuard, (c) => NotesController.get(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Update one of my notes (partial) @method PATCH, PUT */
app.patch('/v1/api/notes/:id', authGuard, (c) => NotesController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));
app.put('/v1/api/notes/:id', authGuard, (c) => NotesController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Delete one of my notes @method DELETE */
app.delete('/v1/api/notes/:id', authGuard, (c) => NotesController.delete(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

export { app as noteRoutes };
