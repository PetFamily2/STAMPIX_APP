import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { PwaButton } from '@/components/pwa-ui/PwaButton';
import { AppText as Text } from '@/components/ui/AppText';
import { BUSINESS_WEB_TOKENS as TOKENS } from '@/lib/design/businessWebTokens';
import { rtlBaseText } from '@/lib/rtl';

export function BusinessWebProductOffers({
  businessId,
  customerUserId,
}: {
  businessId: Id<'businesses'>;
  customerUserId: Id<'users'>;
}) {
  const offers = useQuery(api.campaigns.listCampaignProductOffers, {
    businessId,
    customerUserId,
  });
  const redeemOffer = useMutation(api.campaigns.redeemCampaignProductOffer);
  const [selectedOffer, setSelectedOffer] = useState<Id<'messageLog'> | null>(
    null
  );
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerStatus, setOfferStatus] = useState('');
  return (
    <>
      {offers?.length ? (
        <View style={styles.section}>
          <Text style={styles.title}>הטבות מוצר</Text>
          {offers.map((offer) => (
            <View key={offer.messageId} style={styles.program}>
              <Text style={styles.title}>{offer.productName}</Text>
              <Text style={styles.body}>
                בתוקף עד {new Date(offer.expiresAt).toLocaleDateString('he-IL')}
              </Text>
              <PwaButton
                label={
                  selectedOffer === offer.messageId
                    ? 'אישור מסירת המוצר'
                    : 'מימוש הטבה'
                }
                disabled={offerBusy}
                onPress={async () => {
                  if (selectedOffer !== offer.messageId) {
                    setSelectedOffer(offer.messageId);
                    return;
                  }
                  setOfferBusy(true);
                  setOfferStatus('');
                  try {
                    const result = await redeemOffer({
                      businessId,
                      customerUserId,
                      messageId: offer.messageId,
                    });
                    setOfferStatus(
                      result.alreadyRedeemed
                        ? 'ההטבה כבר מומשה.'
                        : 'מימוש ההטבה נרשם.'
                    );
                  } catch {
                    setOfferStatus('המימוש לא הושלם. בדקו שההטבה עדיין זמינה.');
                  } finally {
                    setOfferBusy(false);
                    setSelectedOffer(null);
                  }
                }}
              />
            </View>
          ))}
        </View>
      ) : null}
      {offerStatus ? (
        <Text style={styles.body} role="status">
          {offerStatus}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  program: {
    gap: 8,
    padding: 12,
    borderRadius: TOKENS.radii.md,
    backgroundColor: TOKENS.colors.elevatedSurface,
  },
  title: {
    ...rtlBaseText,
    ...TOKENS.typography.sectionTitle,
    color: TOKENS.colors.textPrimary,
  },
  body: { ...rtlBaseText, color: TOKENS.colors.textSecondary },
});
