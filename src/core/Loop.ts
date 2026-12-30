export class Loop {
  private frameId = 0;
  private lastTime = 0;
  private running = false;
  private manual = false;
  private dirty = false;
  private nextRender = 0;

  constructor(
    private readonly update: (deltaSeconds: number, elapsedSeconds: number) => void,
    private readonly render: () => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frameId);
  }

  /**
   * Something else advances the game from now on (the test `step` hook): frames
   * no longer add time of their own, and only draw what was stepped, spending
   * at most about a quarter of the main thread on it.
   */
  stepped(): void {
    this.manual = true;
    this.dirty = true;
  }

  private readonly tick = (time: number) => {
    if (!this.running) return;
    if (this.manual) {
      const now = performance.now();
      if (this.dirty && now >= this.nextRender) {
        this.dirty = false;
        this.render();
        const end = performance.now();
        this.nextRender = end + Math.min(3000, (end - now) * 3);
      }
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    // after a long start-up the first frame can carry a timestamp from before start(): never step backwards
    const deltaSeconds = Math.min(Math.max(0, (time - this.lastTime) / 1000), 0.05);
    this.lastTime = time;
    this.update(deltaSeconds, time / 1000);
    this.render();
    this.frameId = requestAnimationFrame(this.tick);
  };
}
