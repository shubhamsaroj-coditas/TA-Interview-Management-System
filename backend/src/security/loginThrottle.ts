interface Entry {
  count: number;
  lockedUntil: number;
}

/**
 * In-memory brute-force protection: after `maxAttempts` failures for the same email and client address,
 * further attempts are refused for `lockoutMs`. A successful login clears the counter.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxAttempts: number,
    private readonly lockoutMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Seconds the caller must still wait, or 0 if the attempt is allowed. */
  retryAfterSeconds(key: string): number {
    const entry = this.entries.get(key);
    if (!entry || entry.lockedUntil <= this.now()) return 0;
    return Math.ceil((entry.lockedUntil - this.now()) / 1000);
  }

  recordFailure(key: string): void {
    const entry = this.entries.get(key);
    // An expired lock starts a fresh count.
    const count = entry && (entry.lockedUntil === 0 || entry.lockedUntil > this.now()) ? entry.count + 1 : 1;
    this.entries.set(key, { count, lockedUntil: count >= this.maxAttempts ? this.now() + this.lockoutMs : 0 });
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }

  /** True while any client address is locked out for this email. */
  isEmailLocked(email: string): boolean {
    const prefix = `${email.toLowerCase()}|`;
    for (const [key, entry] of this.entries) if (key.startsWith(prefix) && entry.lockedUntil > this.now()) return true;
    return false;
  }

  /** Clears every failure count and lock for this email (all client addresses). Returns how many entries were cleared. */
  unlockEmail(email: string): number {
    const prefix = `${email.toLowerCase()}|`;
    let cleared = 0;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) { this.entries.delete(key); cleared++; }
    }
    return cleared;
  }
}
