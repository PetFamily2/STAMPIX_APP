import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  QR_PRESENT_MS,
  SAME_QR_COOLDOWN_MS,
  noteContinuousQr,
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
    const next = noteContinuousQr({
      qr: 'customer-b',
      now: 2_500,
      phase: 'SUCCESS',
      canStartScan: true,
      held: first.held,
    });
    expect(next).toMatchObject({ action: 'decode', reset: true });
    expect(next.held.value).toBe('customer-b');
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
    expect(decision).toEqual({ held, action: 'ignore', reset: false });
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
    expect(
      noteContinuousQr({
        qr: 'customer-b',
        now: 1_200,
        phase: 'OFFLINE',
        canStartScan: true,
        held,
      })
    ).toMatchObject({ action: 'decode', reset: true });
    expect(
      noteContinuousQr({
        qr: 'customer-b',
        now: 1_200,
        phase: 'ERROR',
        canStartScan: true,
        held,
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
    const decision = noteContinuousQr({
      qr: 'customer-a',
      now: seen + SAME_QR_COOLDOWN_MS + QR_PRESENT_MS,
      phase: 'SUCCESS',
      canStartScan: true,
      held: {
        value: 'customer-a',
        seen,
        acceptAfter: seen + SAME_QR_COOLDOWN_MS,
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
    ).toEqual({ held, action: 'ignore', reset: false });
  });

  test('the business scanner resumes detection and keeps the existing action gates', () => {
    const source = readFileSync(
      'components/web-scanner/BusinessScanner.web.tsx',
      'utf8'
    );
    expect(source).toContain('noteContinuousQr(');
    expect(source).toContain('acceptDecode:');
    expect(source).toContain("['SUCCESS', 'ERROR', 'OFFLINE']");
    expect(source).toContain('capture.continueScanning()');
    expect(source).toContain("void commands.current?.action('stamp')");
    expect(source).toContain("state.session.resolution === 'REDEEM_AVAILABLE'");
    expect(source).toContain('אישור מימוש');
    expect(source).toContain("commands.current?.action('undo')");
    expect(source).not.toContain('recentQr');
  });
});
