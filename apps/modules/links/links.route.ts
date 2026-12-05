import { Hono } from 'hono';
import { authGuard } from '../../middlewares/auth.middleware';
import { LinksController } from './links.controller';
import type { AppEnv } from './links.interface';

const app = new Hono<AppEnv>();

// Every links route is private to the signed-in user (admins included).

/**
 * @description List my saved links, pinned first then newest added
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
 * @description My link categories with counts, colours and pins (folders)
 * @method GET
 * Declared before `/:id` so the literal segment isn't captured as an id.
 */
app.get('/v1/api/links/categories', authGuard, (c) => LinksController.categories(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Update one of my folders (categories): colour and/or pin
 * @method PATCH
 * ---------------------------------------
 * @param { String } name Category name
 * @param { String|null } [color] red | orange | amber | green | teal | blue | violet | pink | slate, or null for the default
 * @param { Boolean } [pinned] Pin (true) or unpin (false) the folder
 * Declared before `/:id` so the literal segment isn't captured as an id.
 */
app.patch('/v1/api/links/categories', authGuard, (c) => LinksController.updateFolder(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Save a link (409 if this URL is already saved)
 * @method POST
 * ---------------------------------------
 * @param { String } url Required, absolute http(s), max 2048 chars
 * @param { String } [title] Max 200 chars
 * @param { String } [category] Max 40 chars
 * @param { Boolean } [pinned]
 * @param { Object } [icon] {"kind":"auto"} or {"kind":"tech","techId":<tech stack id>}
 */
app.post('/v1/api/links', authGuard, (c) => LinksController.create(c.req.raw, c.env, c.get('user')!.sub));

/** @description Get one of my links @method GET */
app.get('/v1/api/links/:id', authGuard, (c) => LinksController.get(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/**
 * @description Upload a custom icon for one of my links; raw body, PNG/JPEG/GIF/WebP/ICO, max 64 KB.
 * Committed to the GitHub assets repo (GITHUB_ASSETS_REPO / _BRANCH / _TOKEN); 503 when not configured.
 * @method PUT
 * Declared before `/:id` PUT so the extra segment routes here.
 */
app.put('/v1/api/links/:id/icon', authGuard, (c) => LinksController.putIcon(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/**
 * @description Update one of my links (partial). `icon`: {"kind":"auto"} or {"kind":"tech","techId":n}.
 * @method PATCH, PUT
 */
app.patch('/v1/api/links/:id', authGuard, (c) => LinksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));
app.put('/v1/api/links/:id', authGuard, (c) => LinksController.update(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

/** @description Delete one of my links @method DELETE */
app.delete('/v1/api/links/:id', authGuard, (c) => LinksController.delete(c.req.raw, c.env, c.get('user')!.sub, c.req.param('id')!));

export { app as linkRoutes };
