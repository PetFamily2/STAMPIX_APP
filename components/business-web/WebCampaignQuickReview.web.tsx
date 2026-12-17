import { useAction, useMutation, useQuery } from 'convex/react';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useBusinessWebUnsavedChanges } from '@/components/business-web/BusinessWebRouteContext';
import { PwaButton } from '@/components/pwa-ui/PwaButton';
import { PwaTextField } from '@/components/pwa-ui/PwaTextField';
import { AppText as Text } from '@/components/ui/AppText';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { estimateIncentiveBreakEven } from '@/convex/lib/campaignStrategyReview';
import { useActiveBusiness } from '@/hooks/useActiveBusiness';
import { BUSINESS_WEB_TOKENS as T } from '@/lib/design/businessWebTokens';
import {
  entitlementErrorToHebrewMessage,
  getEntitlementError,
} from '@/lib/entitlements/errors';
import { rtlBaseText } from '@/lib/rtl';

type ReviewProps = {
  campaignId: string;
  requestedBusinessId?: string;
};

export function WebCampaignQuickReview(props: ReviewProps) {
  const { activeBusinessId, activeBusiness } = useActiveBusiness();
  // A changed business, campaign or permission must discard the entire prior form.
  const scope = JSON.stringify([
    activeBusinessId,
    props.requestedBusinessId,
    props.campaignId,
    activeBusiness?.staffRole,
    activeBusiness?.capabilities?.access_campaigns,
    activeBusiness?.capabilities?.access_customers,
    activeBusiness?.capabilities?.activate_send_campaigns,
  ]);
  return <ScopedReview key={scope} {...props} />;
}

function ScopedReview({ campaignId, requestedBusinessId }: ReviewProps) {
  const { activeBusinessId, activeBusiness } = useActiveBusiness();
  const router = useRouter();
  const id = campaignId as Id<'campaigns'>;
  const scoped =
    !!activeBusinessId &&
    (!requestedBusinessId || String(activeBusinessId) === requestedBusinessId);
  const canView = activeBusiness?.capabilities?.access_campaigns === true;
  const canViewCustomers =
    activeBusiness?.capabilities?.access_customers === true;
  const canActivate =
    activeBusiness?.capabilities?.activate_send_campaigns === true;
  const draft = useQuery(
    api.campaigns.getManagementCampaignDraft,
    scoped && canView && activeBusinessId
      ? { businessId: activeBusinessId, campaignId: id, deferStats: true }
      : 'skip'
  );
  const reviewEvidence = useQuery(
    api.campaigns.getManagementCampaignReviewEvidence,
    scoped && canView && canViewCustomers && activeBusinessId
      ? { businessId: activeBusinessId, campaignId: id }
      : 'skip'
  );
  const estimate = useAction(api.campaigns.estimateCampaignAudiencePaged);
  const toggle = useMutation(api.campaigns.setCampaignAutomationEnabled);
  const applyStrategy = useMutation(
    api.campaigns.applyObservedCampaignStrategy
  );
  const [approvedProposal, setApprovedProposal] = useState<string | null>(null);
  const [stats, setStats] = useState<{
    revision: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [showEconomics, setShowEconomics] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [offerEnabled, setOfferEnabled] = useState(false);
  const [offerLimit, setOfferLimit] = useState('');
  const [offerBudget, setOfferBudget] = useState('');
  const [productName, setProductName] = useState('');
  const [margin, setMargin] = useState('');
  const [benefitCost, setBenefitCost] = useState('');
  const [redemptionCount, setRedemptionCount] = useState('');
  const unitCostAgorot = Math.round(Number(benefitCost) * 100);
  const budgetAgorot = Math.round(Number(offerBudget) * 100);
  const limit = Number(offerLimit);
  const validOffer =
    Number.isSafeInteger(limit) &&
    limit >= 1 &&
    limit <= 10_000 &&
    Number.isSafeInteger(unitCostAgorot) &&
    unitCostAgorot > 0 &&
    Number.isSafeInteger(budgetAgorot) &&
    budgetAgorot <= 100_000_000 &&
    limit * unitCostAgorot <= budgetAgorot &&
    productName.trim().length <= 80;
  const economics =
    margin.trim() && benefitCost.trim() && redemptionCount.trim()
      ? estimateIncentiveBreakEven({
          contributionPerIncrementalVisit: Number(margin),
          incentiveCostPerRedemption: Number(benefitCost),
          expectedRedemptions: Number(redemptionCount),
        })
      : null;
  const locked = useRef(false);
  const alive = useRef(true);
  const revision = draft?.updatedAt;
  const proposal = reviewEvidence?.proposal;
  const proposalVersion = JSON.stringify([proposal?.key, revision]);
  const confirmStrategy = !!proposal && approvedProposal === proposalVersion;
  useBusinessWebUnsavedChanges(busy || offerEnabled);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (
      !scoped ||
      !canView ||
      !canViewCustomers ||
      !activeBusinessId ||
      revision === undefined
    )
      return;
    let current = true;
    setConfirmed(false);
    setStats(null);
    void estimate({ businessId: activeBusinessId, campaignId: id })
      .then((value) => {
        if (current) setStats({ revision, total: value.total });
      })
      .catch(() => {
        if (current) setError('לא ניתן לחשב את אומדן הקהל כעת.');
      });
    return () => {
      current = false;
    };
  }, [
    activeBusinessId,
    canView,
    canViewCustomers,
    estimate,
    id,
    revision,
    scoped,
  ]);
  const advanced = () => {
    if (!scoped || !activeBusinessId) return;
    router.replace({
      pathname: '/business/campaign/[campaignId]',
      params: { campaignId, businessId: String(activeBusinessId) },
    } as Href);
  };
  if (!scoped || !canView) {
    return (
      <Text style={styles.body}>
        יש לבחור את העסק המתאים עם הרשאת צפייה בקמפיינים.
      </Text>
    );
  }
  if (!draft) return <Text style={styles.body}>טוענים את הקמפיין…</Text>;

  const rules = draft.rules;
  const audience =
    rules?.audience === 'inactive_days'
      ? `לקוחות שלא היו פעילים במשך ${rules.daysInactive} ימים`
      : rules?.audience === 'new_customers'
        ? `לקוחות שהצטרפו ב־${rules.joinedWithinDays} הימים האחרונים`
        : rules?.audience === 'birthday_today'
          ? 'לקוחות החוגגים היום יום הולדת'
          : rules?.audience === 'anniversary_today'
            ? 'לקוחות החוגגים היום יום נישואין'
            : rules?.audience === 'all_active_members'
              ? 'לקוחות פעילים במועדון'
              : 'קהל לפי הגדרות הקמפיין';
  const isRecurringType = [
    'welcome',
    'winback',
    'birthday',
    'anniversary',
  ].includes(draft.type);
  const currentStats = stats?.revision === draft.updatedAt ? stats : null;
  const allowActivation =
    draft.quickReviewEditable === true &&
    canActivate &&
    isRecurringType &&
    !draft.automationEnabled &&
    draft.scheduleMode !== 'one_time' &&
    !!currentStats;
  const canApproveOffer =
    allowActivation &&
    draft.type === 'winback' &&
    draft.rules?.audience === 'inactive_days' &&
    !!draft.programId &&
    activeBusiness?.staffRole === 'owner';
  const activate = async () => {
    if (
      !activeBusinessId ||
      !scoped ||
      !allowActivation ||
      !confirmed ||
      locked.current ||
      !draft ||
      (offerEnabled && (!canApproveOffer || !validOffer))
    )
      return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await toggle({
        businessId: activeBusinessId,
        campaignId: id,
        enabled: true,
        expectedUpdatedAt: draft.updatedAt,
        ...(offerEnabled
          ? {
              approveWinbackBonus: {
                limit,
                unitCostAgorot,
                budgetAgorot,
                ...(productName.trim()
                  ? { productName: productName.trim() }
                  : {}),
              },
            }
          : {}),
      });
      if (alive.current) {
        setConfirmed(false);
        setOfferEnabled(false);
      }
    } catch (cause) {
      if (alive.current) {
        const entitlement = getEntitlementError(cause);
        setError(
          entitlement
            ? entitlementErrorToHebrewMessage(entitlement)
            : 'לא הצלחנו להפעיל את הקמפיין. בדקו את הנתונים וההרשאה ונסו שוב.'
        );
      }
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <Text style={styles.title}>
        {draft.type === 'winback' ? 'החזרת לקוחות' : 'אישור קמפיין'}
      </Text>
      <View style={styles.card}>
        <Text style={styles.body}>
          {draft.automationEnabled ? 'פעיל · שליחה מתמשכת' : 'ממתין לאישור'}
        </Text>
        <Text style={styles.label}>למי?</Text>
        <Text style={styles.body}>{audience}</Text>
        <Text style={styles.body}>
          {currentStats
            ? `${currentStats.total} לקוחות מתאימים (לפני סינון פניות קודמות)`
            : 'מחשבים קהל…'}
        </Text>
        <Text style={styles.label}>מה יישלח?</Text>
        <View style={styles.preview}>
          <Text style={styles.label}>{draft.messageTitle}</Text>
          <Text style={styles.body}>{draft.messageBody}</Text>
        </View>
        {isRecurringType ? (
          <Text style={styles.body}>
            שליחה אוטומטית למתאימים בלבד, בכפוף להסכמה. ניתן להשהות בכל עת.
          </Text>
        ) : (
          <Text style={styles.body}>
            קמפיין חד־פעמי או מתוזמן. ניתן לבחור מועד שליחה במסך ההגדרות.
          </Text>
        )}
        {canViewCustomers && reviewEvidence ? (
          <PwaButton
            variant="quiet"
            label={showResults ? 'הסתרת תוצאות' : 'תוצאות קמפיין'}
            onPress={() => setShowResults(!showResults)}
          />
        ) : null}
        {canViewCustomers && showResults && reviewEvidence ? (
          <View style={styles.preview}>
            <Text style={styles.label}>תוצאות ומסקנה מהפנייה הקודמת</Text>
            {reviewEvidence ? (
              <>
                <Text style={styles.body}>
                  {reviewEvidence.returned} מתוך {reviewEvidence.contacted}{' '}
                  לקוחות שקיבלו הודעה חזרו בתוך 14 יום.
                </Text>
                <Text style={styles.body}>
                  {reviewEvidence.state === 'review_message_or_offer'
                    ? 'לא נרשמו חזרות במדגם זה. כדאי לבדוק את נוסח ההודעה ולשקול הצעה אמיתית שהעסק יכול לכבד, לפני אישור פעולה נוספת.'
                    : reviewEvidence.state === 'insufficient_evidence'
                      ? 'עדיין אין מספיק תצפיות כדי להמליץ על שינוי.'
                      : 'נרשמו חזרות. המשיכו למדוד לפני שינוי ההצעה.'}
                </Text>
                <Text style={styles.body}>
                  תצפית היסטורית בלבד; אינה מוכיחה שהקמפיין גרם לביקורים או
                  שהנוסח הנוכחי היה זה שנשלח.
                </Text>
                {reviewEvidence.learning.state === 'review_strategy' ? (
                  <Text style={styles.label}>
                    במספר פניות נפרדות עם ההגדרה הנוכחית לא נרשמה חזרה. מומלץ
                    לבחון שינוי אסטרטגיה לפני פנייה נוספת.
                  </Text>
                ) : reviewEvidence.learning.state === 'observe' ? (
                  <Text style={styles.body}>
                    נרשמו {reviewEvidence.learning.returned} חזרות מתוך{' '}
                    {reviewEvidence.learning.contacted} לקוחות בקבוצות נפרדות עם
                    אותה הגדרה. המשיכו לעקוב.
                  </Text>
                ) : (
                  <Text style={styles.body}>
                    עדיין אין מספיק קבוצות מדידה נפרדות עם אותה הגדרת קמפיין כדי
                    להמליץ על שינוי אסטרטגיה.
                  </Text>
                )}
              </>
            ) : (
              <Text style={styles.body}>
                אין עדיין מדידה מלאה ומאומתת לפנייה קודמת.
              </Text>
            )}
          </View>
        ) : null}
        {canActivate &&
        draft.quickReviewEditable &&
        draft.type === 'winback' &&
        offerEnabled ? (
          <>
            <PwaButton
              label={
                showEconomics
                  ? 'הסתרת בדיקת כדאיות'
                  : 'בדיקת כדאיות הטבה (רשות)'
              }
              variant="quiet"
              onPress={() => setShowEconomics((value) => !value)}
            />
            {showEconomics ? (
              <View style={styles.preview}>
                <Text style={styles.label}>הערכת עלות לפני החלטה</Text>
                <PwaTextField
                  label="רווח גולמי מביקור נוסף לפני ההטבה (₪)"
                  value={margin}
                  onChangeText={setMargin}
                />
                <PwaTextField
                  label="עלות ההטבה למימוש (₪)"
                  value={benefitCost}
                  onChangeText={(value) => {
                    setBenefitCost(value);
                    setConfirmed(false);
                  }}
                />
                <PwaTextField
                  label="מספר מימושים משוער"
                  value={redemptionCount}
                  onChangeText={setRedemptionCount}
                />
                {economics ? (
                  <>
                    <Text style={styles.label}>
                      עלות משוערת:{' '}
                      {economics.totalCost.toLocaleString('he-IL', {
                        maximumFractionDigits: 2,
                      })}{' '}
                      ₪
                    </Text>
                    <Text style={styles.body}>
                      נדרשים לפחות {economics.incrementalVisits} ביקורים נוספים
                      כדי לכסות עלות זו, לפי ההנחות שהזנתם.
                    </Text>
                  </>
                ) : (
                  <Text style={styles.body}>
                    הזינו שלושה ערכים תקינים כדי לחשב נקודת איזון.
                  </Text>
                )}
                <Text style={styles.body}>
                  החישוב אינו תחזית מכירות או רווח בפועל. הנתונים אינם נשמרים
                  ואינם משנים את הקמפיין או יוצרים הטבה.
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
        {draft.automationEnabled && draft.winbackBonusEnabled ? (
          <Text style={styles.body}>
            מעקב עם {draft.winbackProductName ?? 'חותמת בונוס'} פעיל ללקוחות שלא
            חזרו.
          </Text>
        ) : null}
        {allowActivation &&
        draft.type === 'winback' &&
        !draft.programId &&
        activeBusiness?.staffRole === 'owner' ? (
          <Text style={styles.body}>
            להפעלת חותמת בונוס, בחרו תחילה כרטיסייה בהגדרות הקמפיין.
          </Text>
        ) : null}
        {canApproveOffer ? (
          <View style={styles.preview}>
            <PwaButton
              label={offerEnabled ? 'הסרת ההטבה מהאישור' : 'הוספת הטבה למעקב'}
              variant="secondary"
              onPress={() => {
                setConfirmed(false);
                setOfferEnabled(!offerEnabled);
                if (offerEnabled) setShowEconomics(false);
              }}
              disabled={busy}
            />
            {offerEnabled ? (
              <>
                <Text style={styles.body}>
                  אחרי 14 ימים לפחות ללא חזרה: הטבה אישית ל־14 יום.
                </Text>
                <PwaTextField
                  label="שם המוצר להטבה (רשות)"
                  value={productName}
                  onChangeText={(value) => {
                    setProductName(value);
                    setConfirmed(false);
                  }}
                />
                <Text style={styles.body}>
                  {productName.trim()
                    ? 'הצוות יאשר את מסירת המוצר מכרטיס הלקוח.'
                    : 'אם שם המוצר נשאר ריק, ההטבה היא חותמת נוספת. היא מתווספת בסריקה כשיש מקום לשתי חותמות בכרטיסייה.'}
                </Text>
                <PwaTextField
                  label="מספר הטבות מרבי"
                  value={offerLimit}
                  onChangeText={(value) => {
                    setOfferLimit(value);
                    setConfirmed(false);
                  }}
                />
                <PwaTextField
                  label="עלות משוערת לכל מימוש (₪)"
                  value={benefitCost}
                  onChangeText={(value) => {
                    setBenefitCost(value);
                    setConfirmed(false);
                  }}
                />
                <PwaTextField
                  label="תקרת עלות כוללת (₪)"
                  value={offerBudget}
                  onChangeText={(value) => {
                    setOfferBudget(value);
                    setConfirmed(false);
                  }}
                />
                {validOffer ? (
                  <Text style={styles.body}>
                    עלות מרבית לפי ההערכה שלכם:{' '}
                    {((limit * unitCostAgorot) / 100).toLocaleString('he-IL')} ₪
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}
        {proposal && activeBusiness?.staffRole === 'owner' ? (
          <View style={styles.preview}>
            <Text style={styles.label}>
              הצעה לשינוי ההודעה לפי תוצאות הקמפיין
            </Text>
            <Text style={styles.label}>{proposal.title}</Text>
            <Text style={styles.body}>{proposal.body}</Text>
            {draft.automationEnabled || draft.scheduleMode === 'one_time' ? (
              <Text style={styles.body}>השהו את הקמפיין לפני אישור ההצעה.</Text>
            ) : (
              <PwaButton
                label={
                  confirmStrategy
                    ? 'אישור ושמירת ההודעה'
                    : 'בחירת ההודעה המוצעת'
                }
                disabled={busy}
                onPress={async () => {
                  if (!confirmStrategy) {
                    setApprovedProposal(proposalVersion);
                    return;
                  }
                  if (!activeBusinessId || locked.current) return;
                  locked.current = true;
                  setBusy(true);
                  setError('');
                  try {
                    await applyStrategy({
                      businessId: activeBusinessId,
                      campaignId: id,
                      expectedUpdatedAt: draft.updatedAt,
                      proposalKey: proposal.key,
                    });
                  } catch {
                    if (alive.current)
                      setError('ההצעה השתנתה או שאין הרשאה לשמור אותה.');
                  } finally {
                    locked.current = false;
                    if (alive.current) {
                      setBusy(false);
                      setApprovedProposal(null);
                    }
                  }
                }}
              />
            )}
          </View>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        {allowActivation ? (
          <>
            {confirmed ? (
              <Text style={styles.label}>
                לאשר שליחה מתמשכת של ההודעה המוצגת לפי הקריטריונים?
              </Text>
            ) : null}
            <PwaButton
              label={confirmed ? 'אישור והפעלה' : 'הפעלה מתמשכת'}
              loading={busy}
              disabled={
                busy || (offerEnabled && (!canApproveOffer || !validOffer))
              }
              onPress={() => (confirmed ? void activate() : setConfirmed(true))}
            />
            {confirmed ? (
              <PwaButton
                variant="quiet"
                label="ביטול"
                disabled={busy}
                onPress={() => setConfirmed(false)}
              />
            ) : null}
          </>
        ) : null}
        {draft.quickReviewEditable ? (
          <PwaButton
            label="הגדרות נוספות"
            variant="secondary"
            disabled={busy}
            onPress={advanced}
          />
        ) : null}
        <PwaButton
          label="חזרה לקמפיינים"
          variant="quiet"
          disabled={busy}
          onPress={() => router.replace('/business/campaigns' as Href)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 12 },
  card: {
    backgroundColor: T.colors.elevatedSurface,
    borderWidth: 1,
    borderColor: T.colors.border,
    borderRadius: T.radii.lg,
    padding: 12,
    gap: 8,
  },
  title: {
    ...rtlBaseText,
    ...T.typography.sectionTitle,
    color: T.colors.textPrimary,
  },
  body: { ...rtlBaseText, ...T.typography.body, color: T.colors.textSecondary },
  label: { ...rtlBaseText, ...T.typography.label, color: T.colors.textPrimary },
  preview: {
    backgroundColor: T.colors.primarySubtle,
    borderRadius: T.radii.md,
    padding: 12,
    gap: 6,
  },
  error: { ...rtlBaseText, ...T.typography.body, color: T.colors.danger },
});
