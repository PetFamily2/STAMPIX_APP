import type { Phase } from './command';

/** Ignore the same QR while it stays in frame, and for a short cooldown after it leaves. */
export const SAME_QR_COOLDOWN_MS = 30_000;
/** Sightings of the same code closer than this are still one presentation. */
export const QR_PRESENT_MS = 8_000;

export type HeldQr = { value: string; seen: number; acceptAfter: number };

const RESET_PHASES: Phase[] = ['SUCCESS', 'ERROR', 'OFFLINE'];
const READY_PHASES: Phase[] = ['IDLE', 'CAMERA_READY'];

export type ContinuousDecision = {
  held: HeldQr | null;
  action: 'decode' | 'ignore';
  reset: boolean;
};

/**
 * Decides whether a detected QR may start a resolve.
 * Redeem confirmation, in-flight commands and an unknown outcome never start one.
 * The same code cannot start another one until it leaves the frame and the cooldown ends.
 */
export function noteContinuousQr(input: {
  qr: string | null;
  now: number;
  phase: Phase;
  canStartScan: boolean;
  held: HeldQr | null;
}): ContinuousDecision {
  const qr = input.qr && input.qr.length > 0 ? input.qr : null;
  if (!qr) {
    return { held: input.held, action: 'ignore', reset: false };
  }
  if (input.held?.value === qr) {
    const stillPresent = input.now - input.held.seen < QR_PRESENT_MS;
    const cooling = input.now < input.held.acceptAfter;
    if (stillPresent || cooling) {
      return {
        held: { ...input.held, seen: input.now },
        action: 'ignore',
        reset: false,
      };
    }
  }
  if (!input.canStartScan) {
    return { held: input.held, action: 'ignore', reset: false };
  }
  const reset = RESET_PHASES.includes(input.phase);
  if (!reset && !READY_PHASES.includes(input.phase)) {
    return { held: input.held, action: 'ignore', reset: false };
  }
  return {
    held: {
      value: qr,
      seen: input.now,
      acceptAfter: input.now + SAME_QR_COOLDOWN_MS,
    },
    action: 'decode',
    reset,
  };
}
