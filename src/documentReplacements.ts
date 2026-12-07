interface Replacement<T> {
  readonly documents: readonly T[];
  readonly generation: number;
  resolve(published: boolean): void;
  reject(error: unknown): void;
}

export class DocumentReplacements<T> {
  private generation = 0;
  private pending: Replacement<T> | undefined;
  private draining = false;

  constructor(private readonly replace: (documents: readonly T[], generation: number) => boolean | Promise<boolean>) {}

  register(): number {
    const generation = ++this.generation;
    this.pending?.resolve(false);
    this.pending = undefined;
    return generation;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  enqueue(documents: readonly T[]): Promise<boolean> {
    const generation = this.register();
    const result = new Promise<boolean>((resolve, reject) => {
      this.pending = { documents, generation, resolve, reject };
    });
    if (!this.draining) this.scheduleDrain();
    return result;
  }

  private scheduleDrain(): void {
    this.draining = true;
    void Promise.resolve().then(() => this.drain());
  }

  private async drain(): Promise<void> {
    while (this.pending !== undefined) {
      const job = this.pending;
      this.pending = undefined;
      try {
        job.resolve(await this.replace(job.documents, job.generation));
      } catch (error) {
        if (this.isCurrent(job.generation)) job.reject(error);
        else job.resolve(false);
      }
    }
    this.draining = false;
  }
}
