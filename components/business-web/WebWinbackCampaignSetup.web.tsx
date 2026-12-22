import { useMutation, useQuery } from 'convex/react';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useBusinessWebUnsavedChanges } from '@/components/business-web/BusinessWebRouteContext';
import { api } from '@/convex/_generated/api';
import { useActiveBusiness } from '@/hooks/useActiveBusiness';
import { buildWebWinbackDraft } from '@/lib/campaigns/webWinbackDraft';
import {
  businessWebTypographyCss,
  BUSINESS_WEB_TOKENS as TOKENS,
} from '@/lib/design/businessWebTokens';

export function WebWinbackCampaignSetup({
  requestedBusinessId,
}: {
  requestedBusinessId?: string;
}) {
  const { activeBusinessId, activeBusiness } = useActiveBusiness();
  const router = useRouter();
  const createDraft = useMutation(api.campaigns.createCampaignDraft);
  const scopeMatches =
    !!activeBusinessId &&
    (!requestedBusinessId || requestedBusinessId === String(activeBusinessId));
  const canView = activeBusiness?.capabilities?.access_campaigns === true;
  const campaigns = useQuery(
    api.campaigns.listManagementCampaignsByBusiness,
    scopeMatches && canView && activeBusinessId
      ? { businessId: activeBusinessId, deferLargeStats: true }
      : 'skip'
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const [days, setDays] = useState('30');
  const [mode, setMode] = useState<'invite' | 'offer'>('invite');
  const [offer, setOffer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const alive = useRef(true);
  useBusinessWebUnsavedChanges(
    days !== '30' || mode !== 'invite' || offer.length > 0
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const canCreate = activeBusiness?.capabilities?.create_campaigns === true;
  const existing = (campaigns ?? []).filter(
    (campaign: { type: string; lifecycle: string }) =>
      campaign.type === 'winback' && campaign.lifecycle !== 'archived'
  );

  if (!scopeMatches || !canView) {
    return (
      <p role="alert" dir="rtl">
        בחרו את העסק שממנו נפתחה הגדרת הקמפיין. לא נוצרה טיוטה.
      </p>
    );
  }

  let preview: ReturnType<typeof buildWebWinbackDraft> | null = null;
  try {
    preview = buildWebWinbackDraft({ days, mode, offer });
  } catch {
    // Invalid edited settings must be corrected before continuing.
  }
  return (
    <section dir="rtl" className="sx-winback">
      <style>{`
        .sx-winback{width:100%;max-width:560px;margin:auto;display:flex;flex-direction:column;gap:${TOKENS.space.md}px;color:${TOKENS.colors.textPrimary};font-family:Heebo,Arial,sans-serif;${businessWebTypographyCss('body')}}
        .sx-winback h1,.sx-winback h2,.sx-winback p{margin:0}
        .sx-winback h1{${businessWebTypographyCss('sectionTitle')}}.sx-winback h2{${businessWebTypographyCss('cardTitle')}}
        .sx-winback p{${businessWebTypographyCss('body')}color:${TOKENS.colors.textSecondary}}
        .sx-winback form,.sx-winback aside{display:flex;flex-direction:column;gap:${TOKENS.space.sm}px;background:${TOKENS.colors.elevatedSurface};padding:12px;border-radius:${TOKENS.radii.lg}px;border:1px solid ${TOKENS.colors.border}}
        .sx-winback label{display:flex;flex-direction:column;gap:8px;${businessWebTypographyCss('label')}}.sx-winback input,.sx-winback textarea{font-family:inherit;font-size:16px;line-height:22px;font-weight:400;padding:12px;min-height:${TOKENS.control.height}px;box-sizing:border-box;border:1px solid ${TOKENS.colors.borderStrong};border-radius:${TOKENS.radii.md}px;max-width:100%;background:${TOKENS.colors.elevatedSurface};color:${TOKENS.colors.textPrimary}}
        .sx-winback button{font-family:inherit;${businessWebTypographyCss('button')}min-height:${TOKENS.control.height}px;padding:10px 18px;border-radius:${TOKENS.radii.md}px;border:1.5px solid ${TOKENS.colors.primary};background:${TOKENS.colors.elevatedSurface};color:${TOKENS.colors.primary};cursor:pointer}
        .sx-winback button[type=submit]{background:${TOKENS.colors.primary};color:${TOKENS.colors.elevatedSurface}}
        .sx-winback button:disabled{opacity:.5;cursor:default}.sx-winback .choices{display:flex;flex-wrap:wrap;gap:8px}.sx-winback button[aria-pressed=true]{background:${TOKENS.colors.primarySubtle};border-width:2px}
        .sx-winback .message-preview{background:${TOKENS.colors.primarySubtle};border-radius:${TOKENS.radii.md}px;padding:${TOKENS.space.md}px;display:flex;flex-direction:column;gap:6px}
        .sx-winback .message-preview strong{${businessWebTypographyCss('label')}}
        .sx-winback button.secondary-link{border:0;min-height:${TOKENS.control.quietHeight}px;padding:4px 8px}
        .sx-winback [role=alert]{color:${TOKENS.colors.danger}}
      `}</style>
      <h1>החזרת לקוחות</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !activeBusinessId ||
            !scopeMatches ||
            !canCreate ||
            inFlight.current ||
            campaigns === undefined
          ) {
            return;
          }
          if (navigator.onLine === false) {
            setError('דרוש חיבור לרשת כדי ליצור טיוטה. לא נשלחה בקשה.');
            return;
          }
          let draft: ReturnType<typeof buildWebWinbackDraft>;
          try {
            draft = buildWebWinbackDraft({ days, mode, offer });
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : 'בדקו את פרטי הקמפיין.'
            );
            return;
          }
          inFlight.current = true;
          setBusy(true);
          setError('');
          void createDraft({
            businessId: activeBusinessId,
            ...draft,
            reuseMatchingWinback: true,
          })
            .then((result) => {
              if (alive.current) {
                router.replace({
                  pathname: '/business/campaign/[campaignId]',
                  params: {
                    campaignId: String(result.campaignId),
                    businessId: String(activeBusinessId),
                    review: '1',
                  },
                } as Href);
              }
            })
            .catch(() => {
              if (alive.current) {
                setError(
                  'לא הצלחנו ליצור את הטיוטה. בדקו חיבור והרשאה ונסו שוב.'
                );
              }
            })
            .finally(() => {
              inFlight.current = false;
              if (alive.current) {
                setBusy(false);
              }
            });
        }}
      >
        <h2>הזמנה לחזור</h2>
        <p>
          לקוחות שלא ביקרו במשך {days || '—'} ימים. רק לקוחות עם הסכמה לדיוור.
        </p>
        {preview ? (
          <div className="message-preview">
            <strong>{preview.messageTitle}</strong>
            <p>{preview.messageBody}</p>
          </div>
        ) : (
          <p>יש להשלים את ההגדרות.</p>
        )}
        <button
          className="secondary-link"
          type="button"
          disabled={busy || !canCreate}
          onClick={() => setShowSettings(!showSettings)}
        >
          {showSettings ? 'סגירת הגדרות' : 'שינוי הגדרות'}
        </button>
        {showSettings ? (
          <>
            <label>
              אחרי כמה ימים ללא פעילות?
              <input
                type="number"
                min={1}
                max={365}
                step={1}
                required={true}
                value={days}
                disabled={busy || !canCreate}
                onChange={(event) => setDays(event.target.value)}
              />
            </label>
            <fieldset
              className="choices"
              style={{ border: 0, padding: 0, margin: 0 }}
            >
              <legend>סוג הפנייה</legend>
              <button
                type="button"
                aria-pressed={mode === 'invite'}
                disabled={busy || !canCreate}
                onClick={() => setMode('invite')}
              >
                הזמנה לחזור
              </button>
              <button
                type="button"
                aria-pressed={mode === 'offer'}
                disabled={busy || !canCreate}
                onClick={() => setMode('offer')}
              >
                הצעה אטרקטיבית
              </button>
            </fieldset>
            {mode === 'offer' ? (
              <label>
                מה ההצעה ללקוח?
                <textarea
                  required={true}
                  minLength={3}
                  maxLength={400}
                  rows={3}
                  value={offer}
                  disabled={busy || !canCreate}
                  onChange={(event) => setOffer(event.target.value)}
                />
              </label>
            ) : null}
            {mode === 'offer' ? (
              <p>תוכן ההודעה בלבד; הטבה במערכת מוגדרת במסך האישור.</p>
            ) : null}
          </>
        ) : null}
        {!canCreate ? <p role="alert">אין הרשאה ליצור קמפיין.</p> : null}
        <p>טיוטה בלבד. שליחה רק לאחר אישור.</p>
        {error ? <p role="alert">{error}</p> : null}
        {campaigns === undefined ? (
          <output>בודקים קמפיינים קיימים בעסק…</output>
        ) : null}
        <button
          type="submit"
          disabled={busy || !canCreate || campaigns === undefined || !preview}
        >
          {busy ? 'מכינים…' : 'המשך לאישור'}
        </button>
      </form>
      {existing.length > 0 ? (
        <aside>
          <button
            type="button"
            onClick={() => setShowExisting(!showExisting)}
            disabled={busy}
          >
            {showExisting
              ? 'הסתרת קמפיינים קיימים'
              : `קמפיינים קיימים (${existing.length})`}
          </button>
          {showExisting ? (
            <>
              {existing.map(
                (campaign: {
                  campaignId: string;
                  messageTitle?: string;
                  lifecycle: string;
                }) => (
                  <button
                    key={campaign.campaignId}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      router.push({
                        pathname: '/business/campaign/[campaignId]',
                        params: {
                          campaignId: campaign.campaignId,
                          businessId: String(activeBusinessId),
                          review: '1',
                        },
                      } as Href)
                    }
                  >
                    {campaign.messageTitle || 'קמפיין החזרה'} ·{' '}
                    {campaign.lifecycle === 'active' ? 'פעיל' : 'לא פעיל'} ·
                    לפתיחה
                  </button>
                )
              )}
            </>
          ) : null}
        </aside>
      ) : null}
    </section>
  );
}
