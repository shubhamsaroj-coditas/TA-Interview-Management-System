interface Entry {
  count: number;
  lockedUntil: number;
  touchedAt: number;
}

/** Failures for one email from any address before it is locked for everyone, as a multiple of the per-address limit. */
const ANY_ADDRESS_FACTOR = 4;
const SWEEP_ABOVE = 5000;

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
    return Math.max(this.waitFor(key), this.waitFor(this.anyAddressKey(key)));
  }

  private waitFor(key: string): number {
    const entry = this.entries.get(key);
    if (!entry || entry.lockedUntil <= this.now()) return 0;
    return Math.ceil((entry.lockedUntil - this.now()) / 1000);
  }

  /** The same email from any address ("email|ip" becomes "email|*"), so changing address does not reset the guesses. */
  private anyAddressKey(key: string): string {
    const cut = key.lastIndexOf('|');
    return cut < 0 ? `${key}|*` : `${key.slice(0, cut)}|*`;
  }

  private bump(key: string, limit: number): void {
    const entry = this.entries.get(key);
    // An expired lock starts a fresh count.
    const count = entry && (entry.lockedUntil === 0 || entry.lockedUntil > this.now()) ? entry.count + 1 : 1;
    this.entries.set(key, { count, lockedUntil: count >= limit ? this.now() + this.lockoutMs : 0, touchedAt: this.now() });
  }

  recordFailure(key: string): void {
    this.sweep();
    this.bump(key, this.maxAttempts);
    if (!key.endsWith('|*')) this.bump(this.anyAddressKey(key), this.maxAttempts * ANY_ADDRESS_FACTOR);
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }

  /** Drops entries that can no longer matter, so guessing random emails cannot grow memory without limit. */
  private sweep(): void {
    if (this.entries.size < SWEEP_ABOVE) return;
    for (const [key, e] of this.entries) {
      const lockOver = e.lockedUntil !== 0 && e.lockedUntil <= this.now();
      const idle = e.lockedUntil === 0 && this.now() - e.touchedAt > this.lockoutMs;
      if (lockOver || idle) this.entries.delete(key);
    }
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
