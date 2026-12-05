import { Hono } from 'hono';
import { authGuard } from '../../middlewares/auth.middleware';
import { LinksController } from './links.controller';
import type { AppEnv } from './links.interface';

const app = new Hono<AppEnv>();

// Every links route is private to the signed-in user (admins included).

/**
 * @description List my saved links, pinned first then most recently changed
 * @method GET
 * ---------------------------------------
 * @param { Number } page
 * @param { Number } limit 1-100
 * @param { String } search Matches title, URL or category
 * @param { String } category Exact category (empty value = uncategorised)
 * @param { Boolean } pinned Filter by pinned state
 */
app.get('/v1/api/links', authGuard, (c) => LinksController.list(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description My link categories with counts (for filter chips)
 * @method GET
 * Declared before `/:id` so the literal segment isn't captured as an id.
 */
app.get('/v1/api/links/categories', authGuard, (c) => LinksController.categories(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Save a link (409 if this URL is already saved)
 * @method POST
 * ---------------------------------------
 * @param { String } url Required, absolute http(s), max 2048 chars
 * @param { String } [title] Max 200 chars
 * @param { String } [category] Max 40 chars
 * @param { Boolean } [pinned]
 */
app.post('/v1/api/links', authGuard, (c) => LinksController.create(c.req.raw, c.env, c.get('user')!.sub));

/** @description Get one of my links @method GET */
app.get('/v1/api/links/:id', authGuard, (c) => LinksController.get(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Update one of my links (partial) @method PATCH, PUT */
app.patch('/v1/api/links/:id', authGuard, (c) => LinksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));
app.put('/v1/api/links/:id', authGuard, (c) => LinksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Delete one of my links @method DELETE */
app.delete('/v1/api/links/:id', authGuard, (c) => LinksController.delete(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

export { app as linkRoutes };
