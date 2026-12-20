import { ServiceUnavailableException } from "@nestjs/common";

function busy() {
  return new ServiceUnavailableException(
    "Upload processing is busy. Retry shortly.",
  );
}

// Only authenticated, size-limited requests reach this queue. Keep both the
// number of retained images and the time holding a transaction bounded.
export class ImageSlots {
  private active = 0;
  private readonly waiting = new Map<() => void, number>();

  constructor(
    private readonly limit: number,
    private readonly backlog: number,
    private readonly waitMs: number,
  ) {}

  async acquire(weight = 1): Promise<void> {
    if (!Number.isSafeInteger(weight) || weight < 1 || weight > this.limit)
      throw new RangeError("Invalid worker capacity");
    if (!this.waiting.size && this.active + weight <= this.limit) {
      this.active += weight;
      return;
    }
    if (this.waiting.size >= this.backlog) throw busy();
    return new Promise<void>((resolve, reject) => {
      const grant = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        if (this.waiting.delete(grant)) {
          reject(busy());
          this.drain();
        }
      }, this.waitMs);
      this.waiting.set(grant, weight);
    });
  }

  release(weight = 1) {
    if (!Number.isSafeInteger(weight) || weight < 1 || weight > this.active)
      throw new RangeError("Invalid worker release");
    this.active -= weight;
    this.drain();
  }

  private drain() {
    // Reserve the full amount before resolving. A preview must never hold
    // one unit while waiting for a second, or be starved by smaller jobs.
    for (const [grant, weight] of this.waiting) {
      if (this.active + weight > this.limit) break;
      this.active += weight;
      this.waiting.delete(grant);
      grant();
    }
  }
}
