/**
 * Time remapping: game time runs along a curve instead of in step with the
 * clock. A killing blow drops it to a crawl, holds, and eases back to full
 * speed; camera, input and HUD stay on real time.
 */
export class TimeWarp {
  enabled = true;
  private t = Infinity;
  private slow = 1;
  private hold = 0;
  private ease = 1;

  /** Slow to `slow`× for `hold` real seconds, then ease back over `ease`. */
  trigger(slow = 0.22, hold = 0.28, ease = 0.5): void {
    if (!this.enabled) return;
    this.t = 0;
    this.slow = slow;
    this.hold = hold;
    this.ease = ease;
  }

  /** Advance by real time; returns how fast game time runs now (0..1]. */
  update(dt: number): number {
    this.t += dt;
    return this.rate;
  }

  get rate(): number {
    if (!this.enabled || this.t >= this.hold + this.ease) return 1;
    const k = Math.max(0, (this.t - this.hold) / this.ease);
    return this.slow + (1 - this.slow) * k * k * (3 - 2 * k);
  }
}
