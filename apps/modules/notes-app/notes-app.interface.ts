import type { JwtPayload } from "../auth/auth.interface";

/**
 * Admin overview of the notes app (notes.pphat.me). Counts only: notes, tasks and links
 * are private to their owner, so no titles, content or URLs ever leave this module.
 */
export interface NotesAppTotals {
	/** Users with at least one note, task or link. */
	activeUsers: number;
	notes: number;
	tasks: number;
	openTasks: number;
	links: number;
	/** Distinct non-empty link categories, summed over users. */
	folders: number;
}

export interface NotesAppUserUsage {
	id: string;
	name: string;
	email: string;
	provider: string;
	notes: number;
	tasks: number;
	openTasks: number;
	links: number;
	/** Latest change to any of the user's notes, tasks or links (ISO). */
	lastActiveAt: string;
}

export interface NotesAppStats {
	totals: NotesAppTotals;
	/** Most recently active first, at most USAGE_LIMIT. */
	users: NotesAppUserUsage[];
}

export const USAGE_LIMIT = 100;

export type AppEnv = {
	Bindings: Env;
	Variables: {
		user?: JwtPayload;
	};
};
