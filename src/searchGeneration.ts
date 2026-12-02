export interface SearchGeneration {
  current: number;
}

export interface SearchJob<TOptions> {
  readonly ticket: number;
  readonly query: string;
  readonly options: TOptions;
}

export function issueSearch(generation: SearchGeneration): number {
  generation.current += 1;
  return generation.current;
}

/**
 * One search runs at a time. A newer keystroke replaces the pending job and
 * asks native code to cancel the scan already in flight. The drain waits on
 * the ready promise from the newest submit. A result is published only when
 * its ticket is still the latest one, including an empty hit list.
 */
export class LatestSearch<TOptions, TResult> {
  private readonly generation: SearchGeneration = { current: 0 };
  private latest: SearchJob<TOptions> | null = null;
  private ready: Promise<void> = Promise.resolve();
  private execute: ((job: SearchJob<TOptions>) => Promise<TResult>) | null = null;
  private publish: ((job: SearchJob<TOptions>, result: TResult) => void) | null = null;
  private pumping = false;

  submit(
    query: string,
    options: TOptions,
    ready: Promise<void>,
    execute: (job: SearchJob<TOptions>) => Promise<TResult>,
    publish: (job: SearchJob<TOptions>, result: TResult) => void,
    cancelNative: () => void,
  ): void {
    const ticket = issueSearch(this.generation);
    cancelNative();
    this.latest = { ticket, query, options };
    this.ready = ready;
    this.execute = execute;
    this.publish = publish;
    if (this.pumping) return;
    this.pumping = true;
    void this.drain();
  }

  invalidate(cancelNative: () => void): void {
    issueSearch(this.generation);
    cancelNative();
    this.latest = null;
  }

  private async drain(): Promise<void> {
    try {
      for (;;) {
        const ready = this.ready;
        try {
          await ready;
        } catch {
          if (ready !== this.ready) continue;
          this.latest = null;
          return;
        }
        if (ready !== this.ready) continue;

        const job = this.latest;
        const execute = this.execute;
        const publish = this.publish;
        if (job == null || execute == null || publish == null || job.ticket !== this.generation.current) {
          if (this.latest === job) this.latest = null;
          return;
        }

        let result: TResult;
        try {
          result = await execute(job);
        } catch {
          if (this.latest != null && this.latest.ticket !== job.ticket) continue;
          this.latest = null;
          return;
        }

        if (job.ticket !== this.generation.current) continue;
        try {
          publish(job, result);
        } catch {
          if (this.latest != null && this.latest.ticket !== job.ticket) continue;
          this.latest = null;
          return;
        }
        if (this.latest?.ticket === job.ticket) {
          this.latest = null;
          return;
        }
      }
    } finally {
      this.pumping = false;
      const pending = this.latest;
      if (
        pending != null &&
        pending.ticket === this.generation.current &&
        this.execute != null &&
        this.publish != null
      ) {
        this.pumping = true;
        void this.drain();
      }
    }
  }
}
