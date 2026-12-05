import type { PaginatedResult } from "../../shared/interfaces";
import type { CreateLinkDto, FolderColor, ILinkRepository, Link, LinkCategory, LinkListParams, UpdateLinkDto } from "./links.interface";

export class LinkService {
	constructor(private readonly repo: ILinkRepository) { }

	list(userId: string, params: LinkListParams): Promise<PaginatedResult<Link>> {
		return this.repo.findAll(userId, params);
	}

	get(userId: string, id: string): Promise<Link | null> {
		return this.repo.findById(userId, id);
	}

	categories(userId: string): Promise<LinkCategory[]> {
		return this.repo.categories(userId);
	}

	create(userId: string, dto: CreateLinkDto): Promise<Link> {
		return this.repo.create(userId, dto);
	}

	update(userId: string, id: string, dto: UpdateLinkDto): Promise<Link | null> {
		return this.repo.update(userId, id, dto);
	}

	delete(userId: string, id: string): Promise<boolean> {
		return this.repo.delete(userId, id);
	}

	techExists(techId: number): Promise<boolean> {
		return this.repo.techExists(techId);
	}

	setFolderColor(userId: string, category: string, color: FolderColor | null): Promise<boolean> {
		return this.repo.setFolderColor(userId, category, color);
	}

	setFolderPinned(userId: string, category: string, pinned: boolean): Promise<boolean> {
		return this.repo.setFolderPinned(userId, category, pinned);
	}

	setUploadedIcon(userId: string, id: string, url: string): Promise<boolean> {
		return this.repo.setUploadedIcon(userId, id, url);
	}
}
