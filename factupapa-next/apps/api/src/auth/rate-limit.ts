interface RateLimitEntry {
  attempts: number;
  resetAt: number;
}

export class LoginRateLimiter {
  private readonly entries = new Map<string, RateLimitEntry>();

  constructor(
    private readonly maximumAttempts: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Tope de claves guardadas: un atacante que prueba usuarios inventados no puede llenar la memoria. */
  private static readonly MAX_ENTRIES = 5_000;

  private prune(currentTime: number): void {
    for (const [key, entry] of this.entries) if (entry.resetAt <= currentTime) this.entries.delete(key);
    // Si aun así hay demasiadas (todas vigentes), se descartan las más antiguas.
    while (this.entries.size >= LoginRateLimiter.MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  consume(key: string): boolean {
    const currentTime = this.now();
    if (this.entries.size >= LoginRateLimiter.MAX_ENTRIES) this.prune(currentTime);
    const current = this.entries.get(key);
    if (!current || current.resetAt <= currentTime) {
      this.entries.set(key, { attempts: 1, resetAt: currentTime + this.windowMs });
      return true;
    }
    if (current.attempts >= this.maximumAttempts) return false;
    current.attempts += 1;
    return true;
  }

  reset(key: string): void {
    this.entries.delete(key);
  }
}
