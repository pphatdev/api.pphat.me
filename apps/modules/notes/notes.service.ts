import type { PaginatedResult } from "../../shared/interfaces";
import type { CreateNoteDto, INoteRepository, Note, NoteListParams, UpdateNoteDto } from "./notes.interface";

export class NoteService {
	constructor(private readonly repo: INoteRepository) { }

	list(userId: string, params: NoteListParams): Promise<PaginatedResult<Note>> {
		return this.repo.findAll(userId, params);
	}

	get(userId: string, id: string): Promise<Note | null> {
		return this.repo.findById(userId, id);
	}

	create(userId: string, dto: CreateNoteDto): Promise<Note> {
		return this.repo.create(userId, dto);
	}

	update(userId: string, id: string, dto: UpdateNoteDto): Promise<Note | null> {
		return this.repo.update(userId, id, dto);
	}

	delete(userId: string, id: string): Promise<boolean> {
		return this.repo.delete(userId, id);
	}
}
