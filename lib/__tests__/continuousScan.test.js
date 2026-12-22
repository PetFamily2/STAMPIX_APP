import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  CUSTOMER_HANDOFF_MS,
  noteContinuousQr,
  QR_PRESENT_MS,
  SAME_QR_COOLDOWN_MS,
  sameCustomerStillProtected,
} from '../web-scanner/continuousScan';

const ready = {
  phase: 'CAMERA_READY',
  canStartScan: true,
  held: null,
};

describe('continuous customer scanning', () => {
  test('a punch can be followed by a different customer, not the same code', () => {
    const first = noteContinuousQr({ ...ready, qr: 'customer-a', now: 1_000 });
    expect(first).toMatchObject({ action: 'decode', reset: false });
    const same = noteContinuousQr({
      qr: 'customer-a',
      now: 2_000,
      phase: 'SUCCESS',
      canStartScan: false,
      held: first.held,
    });
    expect(same.action).toBe('ignore');
    expect(same.reset).toBe(false);
    const rotated = noteContinuousQr({
      qr: 'customer-a-refreshed',
      now: 2_500,
      phase: 'SUCCESS',
      canStartScan: true,
      held: first.held,
    });
    expect(rotated.action).toBe('ignore');
    expect(rotated.held.value).toBe('customer-a');
    const absent = noteContinuousQr({
      qr: null,
      now: 3_000,
      phase: 'SUCCESS',
      canStartScan: true,
      held: rotated.held,
    });
    const next = noteContinuousQr({
      qr: 'customer-b',
      now: absent.held.absentSince + CUSTOMER_HANDOFF_MS,
      phase: 'SUCCESS',
      canStartScan: true,
      held: absent.held,
    });
    expect(next).toMatchObject({ action: 'decode', reset: true });
    expect(next.held.value).toBe('customer-b');
    expect(next.held.acceptAfter).toBe(first.held.acceptAfter);
  });

  test('early next QR stays readable after handoff without another empty frame', () => {
    const original = { value: 'A', seen: 0, acceptAfter: 30000, customerId: 'A' };
    const frame = (held, qr, now, phase = 'SUCCESS') =>
      noteContinuousQr({ ...ready, phase, held, qr, now });
    const start = frame(original, null, 100);
    let held = start.held;
    for (const delay of [10, 100, CUSTOMER_HANDOFF_MS - 1]) {
      const early = frame(held, 'B', 100 + delay);
      expect(early.action).toBe('ignore');
      held = early.held;
    }
    const now = 100 + CUSTOMER_HANDOFF_MS;
    expect(frame(held, 'B', now, 'UNKNOWN_OUTCOME').action).toBe('ignore');
    const next = frame(held, 'B', now);
    expect(next).toMatchObject({ action: 'decode', reset: true });
    expect(next.held.customerId).toBe('A');
    expect(next.held.acceptAfter).toBe(30000);
    expect(frame(next.held, 'B', now + 10).action).toBe('ignore');
    const returned = frame(held, 'A', now);
    expect(frame(returned.held, 'B', now + 5000).action).toBe('ignore');
  });

  test('ten customers proceed after a handoff without waiting out the success timer', () => {
    let held = null;
    let now = 5_000;
    for (let index = 0; index < 10; index += 1) {
      if (held) {
        held = noteContinuousQr({
          qr: null,
          now,
          phase: 'SUCCESS',
          canStartScan: true,
          held,
        }).held;
        now = held.absentSince + CUSTOMER_HANDOFF_MS;
      }
      const decision = noteContinuousQr({
        qr: `token-${index}`,
        now,
        phase: index === 0 ? 'CAMERA_READY' : 'SUCCESS',
        canStartScan: true,
        held,
      });
      expect(decision.action).toBe('decode');
      held = {
        ...decision.held,
        customerId: `customer-${index}`,
        acceptAfter: now + SAME_QR_COOLDOWN_MS,
      };
      now += 200;
    }
  });

  test('a rotated token stays one customer, and a different id is not protected', () => {
    const held = {
      value: 'token-1',
      seen: 1_000,
      acceptAfter: 1_000 + SAME_QR_COOLDOWN_MS,
      customerId: 'customer-a',
    };
    const rotated = noteContinuousQr({
      qr: 'token-2',
      now: 2_000,
      phase: 'SUCCESS',
      canStartScan: true,
      held,
    });
    expect(rotated.action).toBe('ignore');
    expect(rotated.held.customerId).toBe('customer-a');
    expect(rotated.held.value).toBe('token-1');
    const absent = noteContinuousQr({
      qr: null,
      now: 3_000,
      phase: 'SUCCESS',
      canStartScan: true,
      held: rotated.held,
    });
    const resolved = noteContinuousQr({
      qr: 'token-3',
      now: absent.held.absentSince + CUSTOMER_HANDOFF_MS,
      phase: 'SUCCESS',
      canStartScan: true,
      held: absent.held,
    });
    expect(resolved.action).toBe('decode');
    expect(resolved.held.customerId).toBe('customer-a');
    expect(
      sameCustomerStillProtected({
        heldCustomerId: resolved.held.customerId,
        resolvedCustomerId: 'customer-a',
        now: resolved.held.seen,
        acceptAfter: resolved.held.acceptAfter,
      })
    ).toBe(true);
    expect(
      sameCustomerStillProtected({
        heldCustomerId: resolved.held.customerId,
        resolvedCustomerId: 'customer-b',
        now: resolved.held.seen,
        acceptAfter: resolved.held.acceptAfter,
      })
    ).toBe(false);
  });

  test('redemption stays on the confirmation button while another code is in frame', () => {
    const held = {
      value: 'customer-a',
      seen: 1_000,
      acceptAfter: 1_000 + SAME_QR_COOLDOWN_MS,
    };
    const decision = noteContinuousQr({
      qr: 'customer-b',
      now: 2_000,
      phase: 'READY_FOR_ACTION',
      canStartScan: true,
      held,
    });
    expect(decision.action).toBe('ignore');
    expect(decision.reset).toBe(false);
    expect(decision.held.value).toBe('customer-a');
  });

  test('undo and an in-flight command do not start another resolve', () => {
    const held = {
      value: 'customer-a',
      seen: 1_000,
      acceptAfter: 1_000 + SAME_QR_COOLDOWN_MS,
    };
    for (const phase of ['SUCCESS', 'COMMITTING', 'QR_LOCKED', 'RESOLVING']) {
      const decision = noteContinuousQr({
        qr: phase === 'SUCCESS' ? 'customer-a' : 'customer-b',
        now: 1_500,
        phase,
        canStartScan: true,
        held,
      });
      expect(decision.action).toBe('ignore');
      expect(decision.reset).toBe(false);
    }
  });

  test('a communication failure can scan the next customer and not the same code', () => {
    const held = {
      value: 'customer-a',
      seen: 1_000,
      acceptAfter: 1_000 + SAME_QR_COOLDOWN_MS,
    };
    expect(
      noteContinuousQr({
        qr: 'customer-a',
        now: 1_200,
        phase: 'OFFLINE',
        canStartScan: true,
        held,
      }).action
    ).toBe('ignore');
    const absent = noteContinuousQr({
      qr: null,
      now: 2_000,
      phase: 'OFFLINE',
      canStartScan: true,
      held,
    });
    const readyHeld = {
      ...absent.held,
      acceptAfter: absent.held.absentSince,
    };
    expect(
      noteContinuousQr({
        qr: 'customer-b',
        now: readyHeld.absentSince + QR_PRESENT_MS,
        phase: 'OFFLINE',
        canStartScan: true,
        held: readyHeld,
      })
    ).toMatchObject({ action: 'decode', reset: true });
    expect(
      noteContinuousQr({
        qr: 'customer-b',
        now: readyHeld.absentSince + QR_PRESENT_MS,
        phase: 'ERROR',
        canStartScan: true,
        held: readyHeld,
      })
    ).toMatchObject({ action: 'decode', reset: true });
  });

  test('an unknown outcome never starts a resolve', () => {
    const decision = noteContinuousQr({
      qr: 'customer-b',
      now: 5_000,
      phase: 'UNKNOWN_OUTCOME',
      canStartScan: true,
      held: { value: 'customer-a', seen: 1_000, acceptAfter: 2_000 },
    });
    expect(decision.action).toBe('ignore');
    expect(decision.reset).toBe(false);
  });

  test('the same code stays blocked while it remains in frame after the cooldown', () => {
    const held = {
      value: 'customer-a',
      seen: 40_000,
      acceptAfter: SAME_QR_COOLDOWN_MS,
    };
    const decision = noteContinuousQr({
      qr: 'customer-a',
      now: held.seen + QR_PRESENT_MS - 1,
      phase: 'SUCCESS',
      canStartScan: true,
      held,
    });
    expect(decision.action).toBe('ignore');
    expect(decision.held.seen).toBe(held.seen + QR_PRESENT_MS - 1);
  });

  test('the same code can return after it left and the cooldown ended', () => {
    const seen = 1_000;
    const absentSince = seen + SAME_QR_COOLDOWN_MS;
    const decision = noteContinuousQr({
      qr: 'customer-a',
      now: absentSince + QR_PRESENT_MS,
      phase: 'SUCCESS',
      canStartScan: true,
      held: {
        value: 'customer-a',
        seen,
        acceptAfter: seen + SAME_QR_COOLDOWN_MS,
        absentSince,
      },
    });
    expect(decision).toMatchObject({ action: 'decode', reset: true });
  });

  test('a closed scan permission and an empty frame do not decode', () => {
    expect(
      noteContinuousQr({
        qr: 'customer-a',
        now: 1_000,
        phase: 'CAMERA_READY',
        canStartScan: false,
        held: null,
      })
    ).toMatchObject({ action: 'ignore', reset: false, held: null });
    const held = {
      value: 'customer-a',
      seen: 1_000,
      acceptAfter: 31_000,
    };
    expect(
      noteContinuousQr({
        qr: null,
        now: 2_000,
        phase: 'SUCCESS',
        canStartScan: true,
        held,
      })
    ).toEqual({
      held: { ...held, absentSince: 2_000 },
      action: 'ignore',
      reset: false,
    });
  });

  test('the same customer can scan a fresh code for another selected program', () => {
    const sameCustomer = 'customer-a';
    const first = noteContinuousQr({ ...ready, qr: 'qr-one', now: 1_000 });
    const heldForFirstProgram = { ...first.held, customerId: sameCustomer };
    const freshOnSecondProgram = noteContinuousQr({
      ...ready,
      qr: 'qr-two',
      now: 2_000,
      held: null,
    });
    expect(freshOnSecondProgram.action).toBe('decode');
    expect(
      sameCustomerStillProtected({
        heldCustomerId: freshOnSecondProgram.held.customerId,
        resolvedCustomerId: sameCustomer,
        now: 2_100,
        acceptAfter: freshOnSecondProgram.held.acceptAfter,
      })
    ).toBe(false);
    expect(
      sameCustomerStillProtected({
        heldCustomerId: heldForFirstProgram.customerId,
        resolvedCustomerId: sameCustomer,
        now: 2_100,
        acceptAfter: heldForFirstProgram.acceptAfter,
      })
    ).toBe(true);
  });

  test('the business scanner resumes detection and keeps the existing action gates', () => {
    const source = readFileSync(
      'components/web-scanner/BusinessScanner.web.tsx',
      'utf8'
    );
    expect(source).toContain('noteContinuousQr(');
    expect(source).toContain('sameCustomerStillProtected(');
    expect(source).toContain('acceptDecode:');
    expect(source).toContain('onEmptyDecode:');
    expect(source).toContain('writeHeld(look(null).held)');
    expect(source).toContain('heldQrByProgram.current.get(scope.programId)');
    expect(source).toContain(
      'heldQrByProgram.current.set(scope.programId, held)'
    );
    expect(source).toContain('parked.programId !== scope.programId');
    expect(source).toContain(
      'if (!restoreParked.current?.()) resetScan.current?.()'
    );
    expect(source).toContain("['SUCCESS', 'ERROR', 'OFFLINE']");
    expect(source).toContain('capture.continueScanning()');
    expect(source).toContain("void commands.current?.action('stamp')");
    expect(source).toContain("state.session.resolution === 'REDEEM_AVAILABLE'");
    expect(source).toContain('אישור מימוש');
    expect(source).toContain("commands.current?.action('undo')");
    expect(source).toContain('הלקוח הבא');
    expect(source).toContain('בודקים אם נשמרה לפני סריקה נוספת');
    expect(source).toContain("state.phase !== 'UNKNOWN_OUTCOME'");
    expect(source).not.toContain('recentQr');
  });
});
