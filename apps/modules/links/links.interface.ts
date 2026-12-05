import type { PaginatedResult } from "../../shared/interfaces";
import type { JwtPayload } from "../auth/auth.interface";

export const LINK_URL_MAX = 2048;
export const LINK_TITLE_MAX = 200;
export const LINK_CATEGORY_MAX = 40;
/** Uploaded icon size cap (raw bytes). */
export const LINK_ICON_MAX_BYTES = 64 * 1024;

/**
 * Which icon a link shows. `auto` = the site's own favicon (resolved by the client);
 * `tech` = a tech-stack logo; `upload` = an uploaded image's public URL (GitHub assets repo).
 */
export type LinkIcon =
	| { kind: "auto" }
	| { kind: "tech"; techId: number; name: string; logoUrl: string }
	| { kind: "upload"; url: string };

/** What PATCH accepts for `icon`; uploads go through PUT /links/:id/icon. */
export type LinkIconChoice = { kind: "auto" } | { kind: "tech"; techId: number };

/** Public link shape. */
export interface Link {
	id: string;
	url: string;
	title: string;
	/** Empty string = uncategorised. */
	category: string;
	pinned: boolean;
	icon: LinkIcon;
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
	icon_kind: "auto" | "tech" | "upload";
	icon_tech_id: number | null;
	tech_name: string | null;
	tech_logo_url: string | null;
	icon_url: string | null;
}

/** Folder colours: palette keys only (clients map them to theme-aware shades). */
export const FOLDER_COLORS = ["red", "orange", "amber", "green", "teal", "blue", "violet", "pink", "slate"] as const;
export type FolderColor = (typeof FOLDER_COLORS)[number];

export interface LinkCategory {
	name: string;
	count: number;
	/** null = default colour */
	color: FolderColor | null;
	/** Pinned folders are listed first by clients. */
	pinned: boolean;
}

export interface CreateLinkDto {
	url: string;
	title?: string;
	category?: string;
	pinned?: boolean;
}

export type UpdateLinkDto = Partial<CreateLinkDto> & { icon?: LinkIconChoice };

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
	/** Whether an active tech stack with this id exists. */
	techExists(techId: number): Promise<boolean>;
	/** Set (or with null, reset) a folder's colour. False when the user has no links in that category. */
	setFolderColor(userId: string, category: string, color: FolderColor | null): Promise<boolean>;
	/** Pin or unpin a folder. False when the user has no links in that category. */
	setFolderPinned(userId: string, category: string, pinned: boolean): Promise<boolean>;
	/** Point the link at an uploaded image's URL. False when the link isn't the user's. */
	setUploadedIcon(userId: string, id: string, url: string): Promise<boolean>;
}

/** Raster formats accepted for uploads, by magic bytes (the declared Content-Type is ignored). SVG is refused. */
export function sniffIconMime(bytes: Uint8Array): string | null {
	const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
	if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
	if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
	if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif";
	if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
	if (starts(0x00, 0x00, 0x01, 0x00)) return "image/x-icon";
	return null;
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
