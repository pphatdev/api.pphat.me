import type { PaginatedResult } from "../../shared/interfaces";
import type { JwtPayload } from "../auth/auth.interface";

export const LINK_URL_MAX = 2048;
export const LINK_TITLE_MAX = 200;
export const LINK_CATEGORY_MAX = 40;

/** Public link shape. */
export interface Link {
	id: string;
	url: string;
	title: string;
	/** Empty string = uncategorised. */
	category: string;
	pinned: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface LinkRow {
	id: string;
	user_id: string;
	url: string;
	title: string;
	category: string;
	pinned: number;
	created_at: string;
	updated_at: string;
}

export interface LinkCategory {
	name: string;
	count: number;
}

export interface CreateLinkDto {
	url: string;
	title?: string;
	category?: string;
	pinned?: boolean;
}

export type UpdateLinkDto = Partial<CreateLinkDto>;

export interface LinkListParams {
	page: number;
	limit: number;
	search?: string;
	category?: string;
	pinned?: boolean;
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		user?: JwtPayload;
	};
};

export interface ILinkRepository {
	findAll(userId: string, params: LinkListParams): Promise<PaginatedResult<Link>>;
	findById(userId: string, id: string): Promise<Link | null>;
	categories(userId: string): Promise<LinkCategory[]>;
	create(userId: string, dto: CreateLinkDto): Promise<Link>;
	update(userId: string, id: string, dto: UpdateLinkDto): Promise<Link | null>;
	delete(userId: string, id: string): Promise<boolean>;
}

/**
 * @description Normalise a user-supplied URL. Only absolute http(s) URLs without
 * credentials are accepted, so a stored link can never become a `javascript:`
 * or `data:` href in a client.
 * @param { unknown } value Candidate URL
 * @returns { string | null } The normalised URL, or null if not acceptable
 */
export function normalizeLinkUrl(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > LINK_URL_MAX) return null;
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return null;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return null;
	if (url.username || url.password || !url.hostname) return null;
	const normalized = url.toString();
	return normalized.length <= LINK_URL_MAX ? normalized : null;
}
