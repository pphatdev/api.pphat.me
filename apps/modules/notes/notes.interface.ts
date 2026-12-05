import type { PaginatedResult } from "../../shared/interfaces";
import type { JwtPayload } from "../auth/auth.interface";

export const NOTE_TITLE_MAX = 200;
export const NOTE_CONTENT_MAX = 50_000;

/** Public note shape. */
export interface Note {
	id: string;
	title: string;
	content: string;
	pinned: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface NoteRow {
	id: string;
	user_id: string;
	title: string;
	content: string;
	pinned: number;
	created_at: string;
	updated_at: string;
}

export interface CreateNoteDto {
	title?: string;
	content?: string;
	pinned?: boolean;
}

export type UpdateNoteDto = Partial<CreateNoteDto>;

export interface NoteListParams {
	page: number;
	limit: number;
	search?: string;
	pinned?: boolean;
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		user?: JwtPayload;
	};
};

export interface INoteRepository {
	findAll(userId: string, params: NoteListParams): Promise<PaginatedResult<Note>>;
	findById(userId: string, id: string): Promise<Note | null>;
	create(userId: string, dto: CreateNoteDto): Promise<Note>;
	update(userId: string, id: string, dto: UpdateNoteDto): Promise<Note | null>;
	delete(userId: string, id: string): Promise<boolean>;
}
