/** A rendezvous barrier that releases every participant on the same event-loop turn. */
export function createBarrier(parties: number): () => Promise<void> {
  if (!Number.isInteger(parties) || parties < 1) throw new RangeError('parties must be positive');
  let waiting = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    waiting += 1;
    if (waiting === parties) release();
    await gate;
  };
}

/** Stable xorshift32 shuffle. Return the seed with failures to reproduce the same order. */
export function seededShuffle<T>(values: readonly T[], seed: number): T[] {
  let state = seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const swapIndex = (state >>> 0) % (index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex]!, result[index]!];
  }
  return result;
}

export async function runTogether<T>(tasks: readonly (() => Promise<T>)[]): Promise<T[]> {
  const start = createBarrier(tasks.length);
  const results = await Promise.allSettled(
    tasks.map(async (task) => {
      await start();
      return task();
    }),
  );
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}
