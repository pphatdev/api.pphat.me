import { Hono } from 'hono';
import { authGuard } from '../../middlewares/auth.middleware';
import { NotesDomainController } from './notes-domain.controller';

const app = new Hono<{ Bindings: Env; Variables: { user?: { sub: string } } }>();

// The signed-in user's own domain for the notes app (any role). Everyone uses notes.pphat.me
// by default; one custom domain per user, served through Cloudflare for SaaS.

/** @description My notes app domain, or null @method GET */
app.get('/v1/api/notes-domain', authGuard, (c) => NotesDomainController.get(c.req.raw, c.env, c.get('user')!.sub));

/**
 * @description Add my domain (409 if I already have one or it's taken; 503 when not set up)
 * @method PUT
 * ---------------------------------------
 * @param { String } hostname e.g. notes.example.com; CNAME it to the returned target
 */
app.put('/v1/api/notes-domain', authGuard, (c) => NotesDomainController.put(c.req.raw, c.env, c.get('user')!.sub));

/** @description Re-check my domain's verification and certificate with Cloudflare @method POST */
app.post('/v1/api/notes-domain/check', authGuard, (c) => NotesDomainController.check(c.req.raw, c.env, c.get('user')!.sub));

/** @description Remove my domain (and its Cloudflare hostname and route) @method DELETE */
app.delete('/v1/api/notes-domain', authGuard, (c) => NotesDomainController.remove(c.req.raw, c.env, c.get('user')!.sub));

export { app as notesDomainRoutes };
