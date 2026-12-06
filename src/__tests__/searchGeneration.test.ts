import { describe, expect, test } from '@jest/globals';

import { LatestSearch } from '../searchGeneration';

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe('LatestSearch', () => {
  test('runs only the newest query when keystrokes arrive before ready', async () => {
    const ready = deferred<void>();
    const search = new LatestSearch<undefined, string[]>();
    const executed: string[] = [];
    const published: string[][] = [];
    let cancels = 0;
    const cancelNative = () => {
      cancels += 1;
    };
    const publish = (_job: unknown, result: string[]) => {
      published.push(result);
    };
    for (const query of ['j', 'jh', 'jho']) {
      search.submit(
        query,
        undefined,
        ready.promise,
        async (job) => {
          executed.push(job.query);
          return [job.query];
        },
        publish,
        cancelNative,
      );
    }
    ready.resolve();
    await flush();

    expect(cancels).toBe(3);
    expect(executed).toEqual(['jho']);
    expect(published).toEqual([['jho']]);
  });

  test('drops an in-flight result and skips keystrokes that never started', async () => {
    const first = deferred<string[]>();
    const search = new LatestSearch<undefined, string[]>();
    const executed: string[] = [];
    const published: string[][] = [];
    search.submit(
      'j',
      undefined,
      Promise.resolve(),
      async (job) => {
        executed.push(job.query);
        return first.promise;
      },
      (_job, result) => published.push(result),
      () => {},
    );
    await flush();

    search.submit(
      'jh',
      undefined,
      Promise.resolve(),
      async (job) => {
        executed.push(job.query);
        return [job.query];
      },
      (_job, result) => published.push(result),
      () => {},
    );
    search.submit(
      'jhon',
      undefined,
      Promise.resolve(),
      async (job) => {
        executed.push(job.query);
        return [job.query];
      },
      (_job, result) => published.push(result),
      () => {},
    );
    first.resolve(['old']);
    await flush();
    await flush();

    expect(executed).toEqual(['j', 'jhon']);
    expect(published).toEqual([['jhon']]);
  });

  test('publishes an empty hit list when that query is still current', async () => {
    const search = new LatestSearch<undefined, string[]>();
    const published: string[][] = [];
    search.submit(
      'zzzz',
      undefined,
      Promise.resolve(),
      async () => [],
      (_job, result) => published.push(result),
      () => {},
    );
    await flush();
    expect(published).toEqual([[]]);
  });

  test('invalidate discards the result of a search already in flight', async () => {
    const first = deferred<string[]>();
    const search = new LatestSearch<undefined, string[]>();
    const published: string[][] = [];
    let cancels = 0;
    search.submit(
      'jhon',
      undefined,
      Promise.resolve(),
      async () => first.promise,
      (_job, result) => published.push(result),
      () => {
        cancels += 1;
      },
    );
    await flush();
    search.invalidate(() => {
      cancels += 1;
    });
    first.resolve(['old']);
    await flush();

    expect(published).toEqual([]);
    expect(cancels).toBe(2);
  });

  test('waits on the ready promise installed by the newest submit', async () => {
    const older = deferred<void>();
    const newer = deferred<void>();
    const search = new LatestSearch<undefined, string[]>();
    const executed: string[] = [];
    const run = async (job: { query: string }) => {
      executed.push(job.query);
      return [job.query];
    };
    search.submit('j', undefined, older.promise, run, () => {}, () => {});
    search.submit('jho', undefined, newer.promise, run, () => {}, () => {});

    older.resolve();
    await flush();
    expect(executed).toEqual([]);

    newer.resolve();
    await flush();
    expect(executed).toEqual(['jho']);
  });

  test('a ready index runs even if the previous index never becomes ready', async () => {
    const search = new LatestSearch<undefined, string>();
    const published: string[] = [];
    const run = async (job: { query: string }) => job.query;
    const publish = (_job: unknown, result: string) => published.push(result);
    search.submit('old', undefined, deferred<void>().promise, run, publish, () => {});
    search.submit('new', undefined, Promise.resolve(), run, publish, () => {});
    await flush();
    expect(published).toEqual(['new']);
  });

  test('a failed in-flight scan does not drop the newest keystroke', async () => {
    const first = deferred<string[]>();
    const search = new LatestSearch<undefined, string[]>();
    const executed: string[] = [];
    const published: string[][] = [];
    search.submit(
      'j',
      undefined,
      Promise.resolve(),
      async (job) => {
        executed.push(job.query);
        return first.promise;
      },
      (_job, result) => published.push(result),
      () => {},
    );
    await flush();

    search.submit(
      'jhon',
      undefined,
      Promise.resolve(),
      async (job) => {
        executed.push(job.query);
        return [job.query];
      },
      (_job, result) => published.push(result),
      () => {},
    );
    first.reject(new Error('scan failed'));
    await flush();
    await flush();

    expect(executed).toEqual(['j', 'jhon']);
    expect(published).toEqual([['jhon']]);
  });

  test('runs a keystroke submitted after the previous result was published', async () => {
    const search = new LatestSearch<undefined, string[]>();
    const published: string[][] = [];
    const publish = (_job: unknown, result: string[]) => {
      published.push(result);
    };
    search.submit('j', undefined, Promise.resolve(), async (job) => [job.query], publish, () => {});
    await flush();
    search.submit('jhon', undefined, Promise.resolve(), async (job) => [job.query], publish, () => {});
    await flush();

    expect(published).toEqual([['j'], ['jhon']]);
  });
});
