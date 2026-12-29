/**
 * Trusted server clock abstraction for Phase 9 attendance operations.
 * Allows deterministic time control ONLY inside automated tests via direct module calls.
 * NEVER expose any HTTP endpoint, query parameter, or header that overrides this clock.
 */
export interface ServerClock {
  now(): Date;
}

const systemClock: ServerClock = {
  now: () => new Date(),
};

let activeClock: ServerClock = systemClock;

export function getTrustedServerNow(): Date {
  return activeClock.now();
}

export function setTrustedClockForTesting(clock: ServerClock | null): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Clock override is strictly forbidden outside NODE_ENV=test');
  }
  activeClock = clock ?? systemClock;
}
