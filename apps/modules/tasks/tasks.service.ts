import type { CreateTaskDto, ITaskRepository, Task, TaskListParams, UpdateTaskDto } from "./tasks.interface";

export class TaskService {
	constructor(private readonly repo: ITaskRepository) { }

	list(userId: string, params: TaskListParams): Promise<Task[]> {
		return this.repo.findAll(userId, params);
	}

	get(userId: string, id: string): Promise<Task | null> {
		return this.repo.findById(userId, id);
	}

	create(userId: string, dto: CreateTaskDto): Promise<Task> {
		return this.repo.create(userId, dto);
	}

	update(userId: string, id: string, dto: UpdateTaskDto): Promise<Task | null> {
		return this.repo.update(userId, id, dto);
	}

	delete(userId: string, id: string): Promise<boolean> {
		return this.repo.delete(userId, id);
	}
}
