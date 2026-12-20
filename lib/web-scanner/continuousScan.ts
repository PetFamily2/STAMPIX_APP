import type { Phase } from './command';

/** Same verified customer cannot be punched again until this window ends. */
export const SAME_QR_COOLDOWN_MS = 30_000;
/** An identical code seen again inside this gap is still the same presentation. */
export const QR_PRESENT_MS = 8_000;
/** Empty frames longer than this mean the previous code left. Not the success timer. */
export const CUSTOMER_HANDOFF_MS = 1_500;

export type HeldQr = {
  value: string;
  seen: number;
  acceptAfter: number;
  absentSince?: number | null;
  customerId?: string | null;
};

const RESET_PHASES: Phase[] = ['SUCCESS', 'ERROR', 'OFFLINE'];
const READY_PHASES: Phase[] = ['IDLE', 'CAMERA_READY'];

export type ContinuousDecision = {
  held: HeldQr | null;
  action: 'decode' | 'ignore';
  reset: boolean;
};

function awayFor(held: HeldQr, now: number, gap: number) {
  return typeof held.absentSince === 'number' && now - held.absentSince >= gap;
}

/** The success timer does not apply to a different verified customer. */
export function sameCustomerStillProtected(input: {
  heldCustomerId: string | null;
  resolvedCustomerId: string | null;
  now: number;
  acceptAfter: number;
}) {
  return (
    !!input.heldCustomerId &&
    input.heldCustomerId === input.resolvedCustomerId &&
    input.now < input.acceptAfter
  );
}

/**
 * Decides whether a detected QR may start a resolve.
 * Redeem confirmation, in-flight commands and an unknown outcome never start one.
 * A rotating token is not a new customer. A code that appears after the previous
 * one left can be resolved immediately; the success timer is not that gate.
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
    if (!input.held) {
      return { held: null, action: 'ignore', reset: false };
    }
    return {
      held: {
        ...input.held,
        absentSince: input.held.absentSince ?? input.now,
      },
      action: 'ignore',
      reset: false,
    };
  }
  if (input.held && qr === input.held.value) {
    const returned =
      awayFor(input.held, input.now, QR_PRESENT_MS) &&
      input.now >= input.held.acceptAfter;
    if (!returned) {
      return {
        held: { ...input.held, seen: input.now, absentSince: null },
        action: 'ignore',
        reset: false,
      };
    }
  } else if (input.held && qr !== input.held.value) {
    // A new string while the previous code never left is a refreshed token.
    if (!awayFor(input.held, input.now, CUSTOMER_HANDOFF_MS)) {
      // A new code arriving early must not restart the handoff on every frame.
      // No empty frame means no handoff. Seeing the original QR clears the gap.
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
      acceptAfter: input.held?.acceptAfter ?? input.now + SAME_QR_COOLDOWN_MS,
      absentSince: null,
      customerId: input.held?.customerId ?? null,
    },
    action: 'decode',
    reset,
  };
}
