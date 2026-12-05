import type { JwtPayload } from "../auth/auth.interface";
import { FOLDER_COLORS, LINK_CATEGORY_MAX, LINK_TITLE_MAX, normalizeLinkUrl, type FolderColor } from "../links/links.interface";
import { NOTE_CONTENT_MAX, NOTE_TITLE_MAX } from "../notes/notes.interface";
import { TASK_TITLE_MAX, isCalendarDate } from "../tasks/tasks.interface";

/**
 * Bulk import of notes, tasks, links and folder colours into the caller's account
 * (notes.pphat.me moves a signed-out visitor's browser data in after sign-in).
 * One request is one transaction. Clients split large imports into several requests:
 * the body limit (100 KB) and the write rate limit both apply per request.
 */
export const IMPORT_MAX = { notes: 200, tasks: 500, links: 500, folderColors: 100 } as const;

/** Timestamps outside this window are replaced by "now". */
const EARLIEST = Date.parse("2000-01-01T00:00:00.000Z");
const FUTURE_SLACK_MS = 24 * 60 * 60 * 1000;

export interface ImportNote {
	title: string;
	content: string;
	pinned: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface ImportTask {
	title: string;
	dueDate: string | null;
	done: boolean;
	doneAt: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ImportLink {
	url: string;
	title: string;
	category: string;
	pinned: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface ImportFolderColor {
	name: string;
	color: FolderColor;
}

export interface ImportDto {
	notes: ImportNote[];
	tasks: ImportTask[];
	links: ImportLink[];
	folderColors: ImportFolderColor[];
}

export interface ImportResult {
	imported: { notes: number; tasks: number; links: number; folderColors: number };
	/** Links already in the account (same URL) are left as they are. */
	skipped: { links: number };
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		user?: JwtPayload;
	};
};

export interface IImportRepository {
	import(userId: string, dto: ImportDto): Promise<ImportResult>;
}

export class ImportValidationError extends Error { }

/**
 * @description A client-supplied timestamp, normalised to ISO; `fallback` when it is
 * missing, unparseable, before 2000 or more than a day in the future.
 * @param { unknown } value Candidate timestamp
 * @param { string } fallback Value to use instead
 * @param { number } now Current time (ms)
 * @returns { string }
 */
export function importTime(value: unknown, fallback: string, now: number = Date.now()): string {
	if (typeof value !== "string") return fallback;
	const ms = Date.parse(value);
	if (!Number.isFinite(ms) || ms < EARLIEST || ms > now + FUTURE_SLACK_MS) return fallback;
	return new Date(ms).toISOString();
}

function list(body: Record<string, unknown>, key: keyof ImportDto): Record<string, unknown>[] {
	const value = body[key];
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw new ImportValidationError(`${key} must be an array`);
	if (value.length > IMPORT_MAX[key]) throw new ImportValidationError(`${key}: at most ${IMPORT_MAX[key]} per request`);
	return value.map((item, i) => {
		if (!item || typeof item !== "object" || Array.isArray(item)) throw new ImportValidationError(`${key}[${i}] must be an object`);
		return item as Record<string, unknown>;
	});
}

function optionalString(value: unknown, max: number, at: string): string {
	if (value === undefined || value === null) return "";
	if (typeof value !== "string" || value.trim().length > max) throw new ImportValidationError(`${at} must be a string of at most ${max} characters`);
	return value.trim();
}

function optionalBoolean(value: unknown, at: string): boolean {
	if (value === undefined) return false;
	if (typeof value !== "boolean") throw new ImportValidationError(`${at} must be a boolean`);
	return value;
}

/**
 * @description Validate an import body. Any invalid item rejects the whole request
 * (nothing is half-imported); unusable timestamps quietly become "now".
 * @param { Record<string, unknown> } body Parsed JSON body
 * @returns { ImportDto }
 * @throws { ImportValidationError }
 */
export function parseImportBody(body: Record<string, unknown>, now: number = Date.now()): ImportDto {
	const nowIso = new Date(now).toISOString();

	const notes = list(body, "notes").map((n, i): ImportNote => {
		const title = optionalString(n.title, NOTE_TITLE_MAX, `notes[${i}].title`);
		if (n.content !== undefined && (typeof n.content !== "string" || n.content.length > NOTE_CONTENT_MAX)) {
			throw new ImportValidationError(`notes[${i}].content must be a string of at most ${NOTE_CONTENT_MAX} characters`);
		}
		const content = (n.content as string | undefined) ?? "";
		if (!title && !content.trim()) throw new ImportValidationError(`notes[${i}] needs a title or content`);
		const createdAt = importTime(n.createdAt, nowIso, now);
		return { title, content, pinned: optionalBoolean(n.pinned, `notes[${i}].pinned`), createdAt, updatedAt: importTime(n.updatedAt, createdAt, now) };
	});

	const tasks = list(body, "tasks").map((t, i): ImportTask => {
		if (typeof t.title !== "string" || !t.title.trim() || t.title.length > TASK_TITLE_MAX) {
			throw new ImportValidationError(`tasks[${i}].title is required and must be at most ${TASK_TITLE_MAX} characters`);
		}
		const dueDate = t.dueDate ?? null;
		if (dueDate !== null && !isCalendarDate(dueDate)) throw new ImportValidationError(`tasks[${i}].dueDate must be a YYYY-MM-DD date or null`);
		const done = optionalBoolean(t.done, `tasks[${i}].done`);
		const createdAt = importTime(t.createdAt, nowIso, now);
		const updatedAt = importTime(t.updatedAt, createdAt, now);
		return { title: t.title.trim(), dueDate, done, doneAt: done ? importTime(t.doneAt, updatedAt, now) : null, createdAt, updatedAt };
	});

	const links = list(body, "links").map((l, i): ImportLink => {
		const url = normalizeLinkUrl(l.url);
		if (!url) throw new ImportValidationError(`links[${i}].url must be an http(s) URL`);
		const createdAt = importTime(l.createdAt, nowIso, now);
		return {
			url,
			title: optionalString(l.title, LINK_TITLE_MAX, `links[${i}].title`),
			category: optionalString(l.category, LINK_CATEGORY_MAX, `links[${i}].category`),
			pinned: optionalBoolean(l.pinned, `links[${i}].pinned`),
			createdAt,
			updatedAt: importTime(l.updatedAt, createdAt, now),
		};
	});

	const folderColors = list(body, "folderColors").map((f, i): ImportFolderColor => {
		const name = optionalString(f.name, LINK_CATEGORY_MAX, `folderColors[${i}].name`);
		if (!name) throw new ImportValidationError(`folderColors[${i}].name is required`);
		if (!(FOLDER_COLORS as readonly unknown[]).includes(f.color)) {
			throw new ImportValidationError(`folderColors[${i}].color must be one of ${FOLDER_COLORS.join(", ")}`);
		}
		return { name, color: f.color as FolderColor };
	});

	if (!notes.length && !tasks.length && !links.length && !folderColors.length) throw new ImportValidationError("Nothing to import");
	return { notes, tasks, links, folderColors };
}
