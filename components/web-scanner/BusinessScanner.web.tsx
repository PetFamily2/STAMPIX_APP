import { useEffect, useRef, useState } from 'react';
import { BUSINESS_WEB_TOKENS as TOKENS } from '../../lib/design/businessWebTokens';
import { createWebReceiptAdapter } from '../../lib/scanner/webReceiptAdapter';
import { startPreviouslyGrantedCamera } from '../../lib/web-scanner/cameraPermission';
import {
  initialCommand,
  type Scope,
  WebScannerCommands,
} from '../../lib/web-scanner/command';
import {
  type HeldQr,
  noteContinuousQr,
  SAME_QR_COOLDOWN_MS,
  sameCustomerStillProtected,
} from '../../lib/web-scanner/continuousScan';
import {
  attachCameraLifecycle,
  WebQrController,
} from '../../lib/web-scanner/controller';
import { createFrameCapture } from '../../lib/web-scanner/decoder';
import { createHttpTransport } from '../../lib/web-scanner/httpTransport';
import {
  cameraDisplayName,
  cameraStatusMessage,
} from '../../lib/web-scanner/presentation';
import { createRawWorkerDecoder } from '../../lib/web-scanner/rawWorker';
import { withScannerLock } from '../../lib/web-scanner/scannerLock';
import { recoveryIdentity } from '../../lib/web-scanner/recovery';
import {
  readSavedScannerCamera,
  saveScannerCamera,
} from '../../lib/web-scanner/savedCamera';
import { initialScannerState } from '../../lib/web-scanner/state';
import {
  SCAN_HINTS,
  scannerErrorGuidance,
  scannerErrorLabel,
  scannerNeedsSubscription,
  scannerSuccessLabel,
} from '../../lib/web-scanner/userMessage';

/** Web camera and commands use normal Convex Auth and server business permissions. */
export default function BusinessScanner(props: {
  actorId: string;
  businessId: string;
  programId: string;
  token: string;
  url: string;
  enabled: boolean;
  canStartScan?: boolean;
  canManageSubscription?: boolean;
  onManageSubscription?: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const current = useRef(props);
  current.current = props;
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<WebQrController | null>(null);
  const commands = useRef<WebScannerCommands | null>(null);
  const lockLease = useRef<Promise<void>>(Promise.resolve());
  const heldQrByProgram = useRef(new Map<string, HeldQr>());
  const parkedUndo = useRef<{
    session: Record<string, any>;
    receipt: Record<string, any>;
    runtimeId: string;
    programId: string;
  } | null>(null);
  const restoreParked = useRef<(() => boolean) | null>(null);
  const autoStamp = useRef<string | null>(null);
  const resetScan = useRef<(() => boolean) | null>(null);
  const [cameraSaved, setCameraSaved] = useState(() =>
    Boolean(readSavedScannerCamera())
  );
  const [state, setState] = useState(initialCommand);
  const [cameraState, setCameraState] = useState(initialScannerState);
  const [scanHint, setScanHint] = useState<keyof typeof SCAN_HINTS | null>(
    null
  );
  const [waitingForCode, setWaitingForCode] = useState(false);
  const [blocked, setBlocked] = useState<string | null>('מכינים');
  const [benefits, setBenefits] = useState<
    Array<{ rewardId: string; title: string }>
  >([]);
  const [revision, setRevision] = useState(0);
  const [visible, setVisible] = useState(
    () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible'
  );
  const [feedback, setFeedback] = useState<'success' | 'error' | null>(null);
  const [armed, setArmed] = useState<{
    phase: typeof state.phase;
    action: string;
  } | null>(null);
  const isArmed = (action: string) =>
    armed?.phase === state.phase && armed.action === action;
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    const next =
      state.phase === 'SUCCESS' && state.receipt
        ? 'success'
        : state.phase === 'ERROR'
          ? 'error'
          : null;
    setFeedback(next);
    if (!next) {
      return;
    }
    const timer = window.setTimeout(() => setFeedback(null), 900);
    return () => window.clearTimeout(timer);
  }, [state.phase, state.receipt]);
  useEffect(() => {
    const busy = [
      'QR_LOCKED',
      'RESOLVING',
      'COMMITTING',
      'UNKNOWN_OUTCOME',
      'RECONCILING',
    ].includes(state.phase);
    props.onBusy?.(busy);
    window.dispatchEvent(
      new CustomEvent('stampaix:scanner-busy', { detail: busy })
    );
  }, [state.phase, props.onBusy]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: an allowed reset deliberately recreates the runtime via revision.
  useEffect(() => {
    const element = video.current;
    if (!element || !props.enabled) return;
    setBlocked('מכינים את הסורק');
    setArmed(null);
    setScanHint(null);
    setState(initialCommand);
    setCameraState(initialScannerState);
    let disposed = false;
    let releaseLock: (() => void) | undefined;
    let detachCamera: (() => void) | undefined;
    const onNetwork = () => commands.current?.networkChanged();
    const onPageHide = () => {
      camera.current?.suspend();
      commands.current?.invalidate();
    };
    const onPageShow = () => {
      if (!disposed) commands.current?.networkChanged();
    };
    let qrReference: string | null = null;
    let recovery: ReturnType<typeof recoveryIdentity>;
    try {
      recovery = recoveryIdentity(
        sessionStorage,
        `stampaix:web-scanner-recovery:${props.actorId}:${props.businessId}:${props.programId}`
      );
      // Never reuse a resolve runtime after a completed/reset scan.
      if (!recovery.identity.uncertain) recovery.rotate();
    } catch {
      setBlocked('אי אפשר לסרוק');
      return;
    }
    if (!navigator.locks) {
      setBlocked('אי אפשר לסרוק');
      return;
    }
    const scope: Scope = {
      actorId: props.actorId,
      businessId: props.businessId,
      programId: props.programId,
      runtimeId: recovery.identity.runtimeId,
      deviceId: recovery.identity.deviceId,
    };
    const readHeld = () => heldQrByProgram.current.get(scope.programId) ?? null;
    const writeHeld = (held: HeldQr | null) => {
      if (held) heldQrByProgram.current.set(scope.programId, held);
      else heldQrByProgram.current.delete(scope.programId);
    };
    const valid = () =>
      !disposed &&
      current.current.enabled &&
      current.current.actorId === scope.actorId &&
      current.current.businessId === scope.businessId &&
      current.current.programId === scope.programId &&
      !!current.current.token;
    const createTransport =
      process.env.EXPO_PUBLIC_SCANNER_RECEIPTS === 'true'
        ? createWebReceiptAdapter
        : createHttpTransport;
    const transport = createTransport({
      url: props.url,
      token: () => current.current.token,
      online: () =>
        navigator.onLine !== false && document.visibilityState === 'visible',
      valid,
    });
    const lockAbort = new AbortController();
    const retryVisible = () => {
      if (!disposed && document.visibilityState === 'visible') {
        document.removeEventListener('visibilitychange', retryVisible);
        setRevision((r) => r + 1);
      }
    };
    const previousLease = lockLease.current;
    lockLease.current = previousLease
      .then(async () => {
        // Cleanup resolves the previous lease; wait for the browser to release it before reset acquires again.
        if (disposed) return;
        await withScannerLock(
          navigator.locks,
          `stampaix:web-scanner:${scope.actorId}:${scope.businessId}`,
          lockAbort.signal,
          () => setBlocked('סורק אחר פתוח'),
          async () => {
            if (disposed) return;
            if (document.visibilityState !== 'visible') {
              setBlocked('הסורק יופעל כשהחלון יחזור להיות פעיל');
              document.addEventListener('visibilitychange', retryVisible);
              return;
            }
            setBlocked(null);
            const engine = new WebScannerCommands({
              scope,
              transport,
              online: () =>
                navigator.onLine !== false &&
                document.visibilityState === 'visible',
              current: valid,
              checkpoint: recovery.checkpoint,
              recovery: recovery.identity.uncertain,
              recoveredOperation:
                recovery.identity.operation && recovery.identity.operationId
                  ? {
                      operation: recovery.identity.operation,
                      operationId: recovery.identity.operationId,
                    }
                  : undefined,
              onState: (next) => {
                if (!valid()) return;
                if (next.phase === 'SUCCESS') {
                  const parked = parkedUndo.current;
                  if (
                    parked &&
                    next.receipt &&
                    parked.receipt.eventId !== next.receipt.eventId
                  ) {
                    parkedUndo.current = null;
                  }
                  const id = next.session?.customerUserId;
                  const held = readHeld();
                  if (id && held && held.customerId !== String(id)) {
                    writeHeld({
                      ...held,
                      customerId: String(id),
                      acceptAfter: Date.now() + SAME_QR_COOLDOWN_MS,
                    });
                  }
                }
                setArmed(null);
                setState(next);
              },
            });
            commands.current = engine;
            restoreParked.current = () => {
              const parked = parkedUndo.current;
              if (!parked || parked.programId !== scope.programId) return false;
              scope.runtimeId = parked.runtimeId;
              return engine.restoreUndo(parked.session, parked.receipt);
            };
            const look = (qr: string | null) =>
              noteContinuousQr({
                qr,
                now: Date.now(),
                phase: engine.state.phase,
                canStartScan: current.current.canStartScan !== false,
                held: readHeld(),
              });
            resetScan.current = () => {
              if (!engine.reset()) return false;
              try {
                recovery.rotate();
                scope.runtimeId = recovery.identity.runtimeId;
                return true;
              } catch {
                setBlocked('אי אפשר לסרוק');
                return false;
              }
            };
            setState(engine.state);
            const makeDecoder = () =>
              createRawWorkerDecoder((value) => {
                qrReference = value;
              });
            const capture = new WebQrController({
              video: element,
              media: navigator.mediaDevices,
              secure: isSecureContext && location.protocol === 'https:',
              isVisible: () => document.visibilityState === 'visible',
              capture: createFrameCapture(element),
              createDecoder: makeDecoder,
              onEmptyDecode: () => {
                qrReference = null;
                if (valid()) writeHeld(look(null).held);
              },
              acceptDecode: () => {
                if (!valid()) return false;
                const decision = look(qrReference);
                if (decision.action === 'ignore') {
                  writeHeld(decision.held);
                  if (
                    qrReference &&
                    ['CAMERA_READY', 'IDLE', 'SUCCESS'].includes(
                      engine.state.phase
                    )
                  ) {
                    setScanHint(
                      current.current.canStartScan === false
                        ? 'programUnavailable'
                        : 'heldQr'
                    );
                  }
                } else {
                  setScanHint(null);
                }
                return decision.action === 'decode';
              },
              onState: (next) => {
                if (disposed) return;
                setCameraState(next);
                if (next.status === 'scanning') engine.cameraReady();
                if (next.status === 'locked' && qrReference) {
                  const data = qrReference;
                  qrReference = null;
                  const decision = look(data);
                  if (decision.action !== 'decode') {
                    writeHeld(decision.held);
                    capture.continueScanning();
                    return;
                  }
                  if (
                    decision.reset &&
                    engine.state.phase === 'SUCCESS' &&
                    engine.state.session &&
                    engine.state.receipt
                  ) {
                    parkedUndo.current = {
                      session: engine.state.session,
                      receipt: engine.state.receipt,
                      runtimeId: scope.runtimeId,
                      programId: scope.programId,
                    };
                  }
                  if (decision.reset && !resetScan.current?.()) {
                    // Keep the code held so a failed reset cannot stamp every frame.
                    writeHeld(decision.held);
                    capture.continueScanning();
                    return;
                  }
                  writeHeld(decision.held);
                  void engine.decode(data);
                }
              },
            });
            camera.current = capture;
            detachCamera = attachCameraLifecycle(capture, document, window);
            window.addEventListener('online', onNetwork);
            window.addEventListener('offline', onNetwork);
            window.addEventListener('pagehide', onPageHide);
            window.addEventListener('pageshow', onPageShow);
            void startPreviouslyGrantedCamera({
              permissions: navigator.permissions,
              allowed: () =>
                valid() &&
                current.current.canStartScan !== false &&
                engine.state.phase === 'IDLE' &&
                document.visibilityState === 'visible',
              start: () => capture.start(readSavedScannerCamera()),
            });
            await new Promise<void>((resolve) => {
              releaseLock = resolve;
              if (disposed) resolve();
            });
          }
        );
      })
      .catch(() => {
        if (!disposed) setBlocked('אי אפשר לסרוק');
      });
    return () => {
      disposed = true;
      qrReference = null;
      detachCamera?.();
      camera.current?.destroy();
      camera.current = null;
      commands.current?.invalidate();
      commands.current = null;
      resetScan.current = null;
      restoreParked.current = null;
      document.removeEventListener('visibilitychange', retryVisible);
      lockAbort.abort();
      releaseLock?.();
      window.removeEventListener('online', onNetwork);
      window.removeEventListener('offline', onNetwork);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [
    props.actorId,
    props.businessId,
    props.programId,
    props.url,
    props.enabled,
    revision,
  ]);
  useEffect(() => {
    let cancelled = false;
    setBenefits([]);
    if (state.phase !== 'SUCCESS' || !state.session?.customerUserId) return;
    // Read only. No query error message is forwarded to logging/reporting.
    const fetchBenefits = async () => {
      try {
        const { ConvexHttpClient } = await import('convex/browser');
        const { makeFunctionReference } = await import('convex/server');
        const client = new ConvexHttpClient(props.url, {
          auth: props.token,
          logger: false,
          fetch: (input, init) =>
            fetch(input, {
              ...init,
              cache: 'no-store',
              credentials: 'omit',
              redirect: 'error',
            }),
        });
        const rows = await client.query(
          makeFunctionReference<'query'>(
            'referrals:listCustomerAvailableReferralBenefits'
          ),
          {
            businessId: props.businessId,
            customerUserId: state.session?.customerUserId,
            limit: 12,
          }
        );
        client.clearAuth();
        if (!cancelled)
          setBenefits(
            rows.map((r: any) => ({
              rewardId: r.rewardId,
              title: r.benefitTitle ?? 'הטבה',
            }))
          );
      } catch {
        /* Read failure leaves no redeem buttons. */
      }
    };
    void fetchBenefits();
    return () => {
      cancelled = true;
    };
  }, [
    state.phase,
    state.session?.customerUserId,
    props.url,
    props.token,
    props.businessId,
  ]);
  useEffect(() => {
    if (state.phase !== 'READY_FOR_ACTION' || !state.session) return;
    const held = heldQrByProgram.current.get(current.current.programId);
    const resolvedId = state.session.customerUserId
      ? String(state.session.customerUserId)
      : null;
    if (
      sameCustomerStillProtected({
        heldCustomerId: held?.customerId ?? null,
        resolvedCustomerId: resolvedId,
        now: Date.now(),
        acceptAfter: held?.acceptAfter ?? 0,
      })
    ) {
      if (!restoreParked.current?.()) resetScan.current?.();
      setScanHint('sameCustomer');
      camera.current?.continueScanning();
      return;
    }
    if (state.session.resolution === 'REDEEM_AVAILABLE') return;
    const sessionId = String(state.session.scanSessionId ?? '');
    if (!sessionId || autoStamp.current === sessionId) return;
    autoStamp.current = sessionId;
    parkedUndo.current = null;
    navigator.vibrate?.(80);
    void commands.current?.action('stamp');
  }, [state.phase, state.session]);
  useEffect(() => {
    if (!['SUCCESS', 'ERROR', 'OFFLINE'].includes(state.phase)) return;
    camera.current?.continueScanning();
  }, [state.phase]);
  useEffect(() => {
    setWaitingForCode(false);
    if (
      !visible ||
      cameraState.status !== 'scanning' ||
      state.phase !== 'CAMERA_READY'
    ) {
      return;
    }
    const timeout = window.setTimeout(() => setWaitingForCode(true), 5_000);
    return () => window.clearTimeout(timeout);
  }, [visible, cameraState.status, state.phase]);
  const ready = state.phase === 'READY_FOR_ACTION';
  const success = state.phase === 'SUCCESS';
  const cameraActive =
    cameraState.status === 'scanning' || cameraState.status === 'locked';
  const requestingCamera = cameraState.status === 'requesting';
  const cameraError = [
    'denied',
    'no-camera',
    'error',
    'insecure',
    'unsupported',
  ].includes(cameraState.status);
  const redeem = state.session?.resolution === 'REDEEM_AVAILABLE';
  const membership = state.session?.membership;
  const stampProgress =
    membership && typeof membership.currentStamps === 'number'
      ? `${membership.currentStamps}/${membership.maxStamps}`
      : null;
  const nextCustomer = () => {
    if (!resetScan.current?.()) return;
    setScanHint(null);
    camera.current?.continueScanning();
  };
  const scanError = state.phase === 'ERROR' || state.phase === 'OFFLINE';
  const visibleHint =
    cameraState.status === 'scanning' &&
    ['IDLE', 'CAMERA_READY', 'SUCCESS'].includes(state.phase)
      ? scanHint
        ? SCAN_HINTS[scanHint]
        : waitingForCode && state.phase === 'CAMERA_READY'
          ? SCAN_HINTS.noQr
          : null
      : null;
  const showPanel =
    !!blocked ||
    cameraState.status === 'idle' ||
    cameraError ||
    ready ||
    success ||
    scanError ||
    !!visibleHint ||
    state.phase === 'UNKNOWN_OUTCOME';
  const busy = [
    'QR_LOCKED',
    'RESOLVING',
    'COMMITTING',
    'UNKNOWN_OUTCOME',
    'RECONCILING',
  ].includes(state.phase);
  return (
    <main
      className="sx-scan"
      data-scanner-phase={state.phase}
      data-scanner-code={state.code ?? ''}
      dir="rtl"
    >
      <style>{SCANNER_CHROME}</style>
      <div className="sx-camera" data-camera-active={cameraActive}>
        <video
          ref={video}
          playsInline={true}
          muted={true}
          aria-label="מצלמת סריקת קוד לקוח"
        />
        {cameraActive && visible ? (
          <div
            className="sx-target"
            data-feedback={feedback ?? undefined}
            data-scanning={
              cameraState.status === 'scanning' &&
              !feedback &&
              ['CAMERA_READY', 'IDLE', 'SUCCESS', 'ERROR'].includes(state.phase)
            }
            aria-hidden="true"
          >
            <span className="sx-corner sx-top-right" />
            <span className="sx-corner sx-top-left" />
            <span className="sx-corner sx-bottom-right" />
            <span className="sx-corner sx-bottom-left" />
            <span className="sx-scan-line" />
            {feedback === 'success' ? (
              <span className="sx-check">✓</span>
            ) : null}
          </div>
        ) : null}
      </div>
      {!cameraSaved && cameraState.cameras.length > 1 ? (
        <label>
          מצלמה
          <select
            aria-label="בחירת מצלמה"
            disabled={!!blocked || requestingCamera}
            value={cameraState.selectedCamera}
            onChange={(event) => void camera.current?.start(event.target.value)}
          >
            {cameraState.cameras.map((c, index) => (
              <option value={c.id} key={c.id}>
                {cameraDisplayName(c.label, index)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              saveScannerCamera(cameraState.selectedCamera);
              setCameraSaved(true);
            }}
          >
            אישור
          </button>
        </label>
      ) : null}
      {showPanel ? (
        <section className="sx-copy">
          {blocked ? <p role="alert">{blocked}</p> : null}
          {cameraError ? (
            <p role="alert">{cameraStatusMessage(cameraState.status)}</p>
          ) : null}
          {scanError ? (
            <div className="sx-scan-error" role="alert">
              <strong>{scannerErrorLabel(state.code)}</strong>
              <p>{scannerErrorGuidance(state.code)}</p>
            </div>
          ) : null}
          {visibleHint && !blocked ? (
            <output className="sx-scan-hint">{visibleHint}</output>
          ) : null}
          {state.phase === 'UNKNOWN_OUTCOME' ? (
            <p role="alert">הפעולה נשלחה. בודקים אם נשמרה לפני סריקה נוספת.</p>
          ) : null}
          {scannerNeedsSubscription(state.code) && state.phase === 'ERROR' ? (
            props.canManageSubscription && props.onManageSubscription ? (
              <button
                type="button"
                className="primary"
                onClick={props.onManageSubscription}
              >
                ניהול מנוי
              </button>
            ) : (
              <p>פנו לבעלים</p>
            )
          ) : null}
          {ready && redeem && state.session ? (
            <>
              <p className="sx-name">{state.session.customerDisplayName}</p>
              {stampProgress ? (
                <p className="sx-progress">{stampProgress}</p>
              ) : null}
              <p>הטבה מוכנה למימוש</p>
            </>
          ) : null}
          {success ? (
            <>
              <p className="sx-name">
                {state.session?.customerDisplayName ?? ''}
              </p>
              <p>{scannerSuccessLabel(state.receipt)}</p>
            </>
          ) : null}
          <div className="sx-actions">
            {(cameraError || cameraState.status === 'idle') && !cameraActive ? (
              <button
                className="primary"
                type="button"
                disabled={!!blocked || requestingCamera}
                onClick={() => void camera.current?.start()}
              >
                הפעלת מצלמה
              </button>
            ) : null}
            {ready && redeem ? (
              <button
                className="primary"
                type="button"
                onClick={() => {
                  if (redeem && !isArmed('redeem')) {
                    setArmed({ phase: state.phase, action: 'redeem' });
                    return;
                  }
                  setArmed(null);
                  void commands.current?.action(redeem ? 'redeem' : 'stamp');
                }}
              >
                {redeem
                  ? isArmed('redeem')
                    ? 'אישור מימוש'
                    : 'ממשו פרס'
                  : 'אישור חותמת'}
              </button>
            ) : null}
            {success && state.receipt?.redemptionContinuationAvailableUntil ? (
              <button
                type="button"
                onClick={() => void commands.current?.action('continuation')}
              >
                מימוש פרס
              </button>
            ) : null}
            {success &&
            state.receipt?.undoAvailableUntil &&
            !state.receipt.undoBlockedReason ? (
              <button
                type="button"
                onClick={() => {
                  if (!isArmed('undo')) {
                    setArmed({ phase: state.phase, action: 'undo' });
                    return;
                  }
                  setArmed(null);
                  void commands.current?.action('undo');
                }}
              >
                {isArmed('undo') ? 'אישור ביטול' : 'ביטול'}
              </button>
            ) : null}
            {success
              ? benefits.map((benefit) => (
                  <button
                    type="button"
                    key={benefit.rewardId}
                    onClick={() => {
                      const action = `benefit:${benefit.rewardId}`;
                      if (!isArmed(action)) {
                        setArmed({ phase: state.phase, action });
                        return;
                      }
                      setArmed(null);
                      void commands.current?.action(
                        'referral',
                        benefit.rewardId
                      );
                    }}
                  >
                    {isArmed(`benefit:${benefit.rewardId}`)
                      ? 'אישור הטבה'
                      : benefit.title}
                  </button>
                ))
              : null}
            {success ? (
              <button type="button" onClick={nextCustomer}>
                הלקוח הבא
              </button>
            ) : null}
            {state.phase === 'UNKNOWN_OUTCOME' ? (
              <button
                type="button"
                onClick={() => void commands.current?.reconcile()}
              >
                בדיקת תוצאה
              </button>
            ) : null}
            {state.phase === 'UNKNOWN_OUTCOME' &&
            ['stamp', 'redeem', 'continuation', 'undo'].includes(
              state.operation ?? ''
            ) ? (
              <button
                type="button"
                onClick={() => void commands.current?.retrySameSession()}
              >
                נסו שוב
              </button>
            ) : null}
            {!success &&
            state.phase !== 'UNKNOWN_OUTCOME' &&
            (state.phase !== 'IDLE' || cameraActive) ? (
              <button
                type="button"
                disabled={busy || !!blocked || requestingCamera}
                onClick={() => {
                  if (commands.current?.reset()) {
                    camera.current?.reset();
                    setRevision((r) => r + 1);
                  }
                }}
              >
                סריקת לקוח נוסף
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </main>
  );
}

const SCANNER_CHROME = `
.sx-scan{width:100%;display:flex;flex-direction:column;gap:16px;box-sizing:border-box;padding:16px 0;font-family:Heebo,Arial,sans-serif;color:${TOKENS.colors.textPrimary}}
.sx-scan h2{margin:0;font-size:18px;line-height:26px;font-weight:600;text-align:right}
.sx-scan p{margin:0;text-align:right;color:${TOKENS.colors.textSecondary};line-height:1.6;overflow-wrap:anywhere}
.sx-camera{position:relative;overflow:hidden;border-radius:${TOKENS.radii.lg}px;background:${TOKENS.colors.subtleSurface};width:min(100%,420px);aspect-ratio:3/2;max-height:min(34vh,240px);margin-inline:auto}
.sx-camera video{width:100%;height:100%;object-fit:cover;background:#0B1220}
.sx-name{color:${TOKENS.colors.textPrimary};font-weight:600}
.sx-progress{font-size:22px;font-weight:600;color:${TOKENS.colors.textPrimary}}
.sx-camera-placeholder{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;box-sizing:border-box;color:${TOKENS.colors.textSecondary}}
.sx-camera-placeholder strong{color:${TOKENS.colors.textPrimary};font-size:18px}
.sx-target{position:absolute;inset:7% 18%;overflow:hidden;pointer-events:none;color:#4185ff}
.sx-corner{position:absolute;width:26px;height:26px;border-color:currentColor;border-style:solid;filter:drop-shadow(0 0 4px rgba(65,133,255,.6))}
.sx-top-right{top:0;right:0;border-width:3px 3px 0 0;border-radius:0 12px 0 0}.sx-top-left{top:0;left:0;border-width:3px 0 0 3px;border-radius:12px 0 0 0}
.sx-bottom-right{bottom:0;right:0;border-width:0 3px 3px 0;border-radius:0 0 12px 0}.sx-bottom-left{bottom:0;left:0;border-width:0 0 3px 3px;border-radius:0 0 0 12px}
.sx-scan-line{position:absolute;left:3%;right:3%;top:0;height:100%;opacity:0;background:linear-gradient(to bottom,rgba(110,181,255,.95),rgba(65,133,255,.25) 2px,transparent 12px);transform:translateY(0)}
.sx-target[data-scanning=true] .sx-scan-line{opacity:.85;animation:sx-sweep 2.4s ease-in-out infinite alternate}
.sx-target[data-feedback=success]{color:#42db90}.sx-target[data-feedback=error]{color:#f07676}
.sx-target[data-feedback]::before{content:'';position:absolute;inset:0;border-radius:12px;background:currentColor;opacity:.12;animation:sx-feedback .9s ease-out both}
.sx-check{position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-size:48px;font-weight:700;text-shadow:0 1px 8px #16865c;animation:sx-feedback .9s ease-out both}
@keyframes sx-sweep{from{transform:translateY(0)}to{transform:translateY(100%)}}
@keyframes sx-feedback{0%{opacity:0}20%,65%{opacity:.85}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.sx-target[data-scanning=true] .sx-scan-line{animation:none;opacity:.65;top:50%}.sx-target[data-feedback]::before,.sx-check{animation:none}}
.sx-copy{display:flex;flex-direction:column;gap:12px}
.sx-scan-hint{color:${TOKENS.colors.textSecondary};line-height:1.6;text-align:right;overflow-wrap:anywhere}
.sx-scan-error{display:grid;gap:4px;padding:12px;border-radius:${TOKENS.radii.md}px;border:1px solid ${TOKENS.colors.danger};background:${TOKENS.colors.dangerSubtle};color:${TOKENS.colors.danger};text-align:right;overflow-wrap:anywhere}
.sx-actions{display:flex;flex-direction:column;gap:8px}
.sx-scan button{min-height:${TOKENS.control.height}px;padding:12px;border-radius:${TOKENS.radii.md}px;border:1px solid ${TOKENS.colors.borderStrong};background:${TOKENS.colors.elevatedSurface};color:${TOKENS.colors.primary};font:600 16px/1.4 Heebo,Arial,sans-serif;cursor:pointer}
.sx-scan button.primary{background:${TOKENS.colors.primary};border-color:${TOKENS.colors.primary};color:${TOKENS.colors.elevatedSurface}}
.sx-scan button:disabled{opacity:.45;cursor:default}
.sx-billing{display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:${TOKENS.radii.md}px;background:${TOKENS.colors.primary};color:${TOKENS.colors.elevatedSurface};font:600 16px/1 Heebo,Arial,sans-serif;text-decoration:none}
.sx-scan label{display:flex;flex-direction:column;gap:8px}
.sx-scan select{width:100%;min-width:0;min-height:${TOKENS.control.height}px;padding:8px 12px;background:${TOKENS.colors.elevatedSurface};color:${TOKENS.colors.textPrimary};border-radius:${TOKENS.radii.md}px;border:1px solid ${TOKENS.colors.borderStrong};font:400 16px Heebo,Arial,sans-serif}
@media (min-width:1024px){
  .sx-scan{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,340px);align-items:start;padding:24px 0}
  .sx-camera{grid-column:1;grid-row:1}
  .sx-copy{grid-column:2;grid-row:1}
}
`;
