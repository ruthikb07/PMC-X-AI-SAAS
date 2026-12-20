// Each batch is private to the user, project and validated filters. Close it
// before the transaction starts. Later arrivals must take a new snapshot.
export function dashboardReader<Filters, Result>(
  read: (user: string, project: string, filters: Filters) => Promise<Result>,
) {
  const waiting = new Map<string, Promise<Result>>();
  const running = new Map<string, Promise<void>>();
  return (user: string, project: string, filters: Filters) => {
    const key = JSON.stringify([user, project, filters]);
    const existing = waiting.get(key);
    if (existing) return existing;
    const previous = running.get(key);
    // Collect new arrivals while the last read is busy. Never wait indefinitely
    // for a blocked transaction before checking a later caller's permissions.
    const start = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, previous ? 150 : 6);
      previous?.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    const result: Promise<Result> = start.then(() => {
      waiting.delete(key);
      const finished = () => {
        if (running.get(key) === idle) running.delete(key);
      };
      const idle: Promise<void> = result.then(finished, finished);
      running.set(key, idle);
      return read(user, project, filters);
    });
    waiting.set(key, result);
    return result;
  };
}
