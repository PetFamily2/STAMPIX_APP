import { useMutation } from 'convex/react';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppText as Text } from '@/components/ui/AppText';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { BUSINESS_WEB_TOKENS as TOKENS } from '@/lib/design/businessWebTokens';
import { getEditConflictError } from '@/lib/errors/editConflicts';
import { flexDirection } from '@/lib/rtl';
import {
  readFailureCode,
  uploadPickedImage,
} from '@/lib/uploads/pickedImageUpload';

type BusinessLogoFieldProps = {
  businessId: Id<'businesses'>;
  businessName: string;
  canEdit: boolean;
  expectedUpdatedAt: number | null;
  logoUrl: string | null;
  onRevision: (updatedAt: number) => void;
};

export function BusinessLogoField({
  businessId,
  businessName,
  canEdit,
  expectedUpdatedAt,
  logoUrl,
  onRevision,
}: BusinessLogoFieldProps) {
  const generateUploadUrl = useMutation(
    api.business.generateBusinessLogoUploadUrl
  );
  const setBusinessLogo = useMutation(api.business.setBusinessLogo);
  const [overrideUrl, setOverrideUrl] = useState<string | null | undefined>(
    undefined
  );
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState('');
  const shownUrl = overrideUrl === undefined ? logoUrl : overrideUrl;
  const initial = businessName.trim().charAt(0) || 'ע';

  const chooseLogo = async () => {
    if (!canEdit || busy) {
      return;
    }
    setError('');
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
    });
    if (result.canceled || result.assets.length === 0) {
      return;
    }
    const asset = result.assets[0];
    if (!asset?.uri) {
      return;
    }
    setBusy('upload');
    try {
      const { uploadUrl } = await generateUploadUrl({ businessId });
      const uploaded = await uploadPickedImage(uploadUrl, asset);
      const saved = await setBusinessLogo({
        businessId,
        expectedUpdatedAt: expectedUpdatedAt ?? undefined,
        storageId: uploaded.storageId as Id<'_storage'>,
      });
      setOverrideUrl(saved.logoUrl);
      onRevision(saved.updatedAt);
    } catch (error) {
      setError(logoFailureMessage(error, 'save'));
    } finally {
      setBusy(null);
    }
  };

  const removeLogo = async () => {
    if (!canEdit || busy || !shownUrl) {
      return;
    }
    setBusy('remove');
    setError('');
    try {
      const saved = await setBusinessLogo({
        businessId,
        expectedUpdatedAt: expectedUpdatedAt ?? undefined,
        remove: true,
      });
      setOverrideUrl(null);
      onRevision(saved.updatedAt);
    } catch (error) {
      setError(logoFailureMessage(error, 'remove'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>לוגו העסק</Text>
      <Text style={styles.helper}>
        הלוגו מופיע על כרטיסיות Classic Stamp ובעמודי העסק. זה לא תמונת
        כרטיסייה. אפשר להשאיר את השדה ריק, ואז יוצג שם העסק.
      </Text>
      <View style={styles.row}>
        {shownUrl ? (
          <Image
            accessibilityLabel={`לוגו ${businessName}`}
            source={{ uri: shownUrl }}
            style={styles.preview}
          />
        ) : (
          <View
            accessibilityLabel={`אין לוגו, מוצג ${businessName}`}
            style={styles.fallback}
          >
            <Text style={styles.fallbackText}>{initial}</Text>
          </View>
        )}
        <View style={styles.actions}>
          {canEdit ? (
            <Pressable
              accessibilityLabel={
                shownUrl ? 'החלפת לוגו העסק' : 'העלאת לוגו העסק'
              }
              accessibilityRole="button"
              accessibilityState={{
                busy: busy === 'upload',
                disabled: busy !== null,
              }}
              disabled={busy !== null}
              onPress={() => {
                void chooseLogo();
              }}
              style={({ pressed }) => [
                styles.primary,
                pressed ? styles.pressed : null,
                busy ? styles.disabled : null,
              ]}
            >
              {busy === 'upload' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryText}>
                  {shownUrl ? 'החלפת לוגו' : 'העלאת לוגו'}
                </Text>
              )}
            </Pressable>
          ) : (
            <Text style={styles.helper}>צפייה בלבד</Text>
          )}
          {canEdit && shownUrl ? (
            <Pressable
              accessibilityLabel="הסרת לוגו העסק"
              accessibilityRole="button"
              accessibilityState={{
                busy: busy === 'remove',
                disabled: busy !== null,
              }}
              disabled={busy !== null}
              onPress={() => {
                void removeLogo();
              }}
              style={({ pressed }) => [
                styles.secondary,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={styles.secondaryText}>
                {busy === 'remove' ? 'מסירים…' : 'הסרת לוגו'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function logoFailureMessage(error: unknown, action: 'save' | 'remove') {
  if (getEditConflictError(error)) {
    return 'פרטי העסק עודכנו במקום אחר. טענו את הגרסה העדכנית ונסו שוב.';
  }
  switch (readFailureCode(error)) {
    case 'IMAGE_TYPE':
    case 'LOGO_FILE_TYPE':
      return 'אפשר להעלות לוגו בפורמט JPG, PNG או WebP.';
    case 'IMAGE_TOO_LARGE':
    case 'LOGO_FILE_TOO_LARGE':
      return 'הלוגו גדול מדי. הגודל המרבי הוא 2MB.';
    case 'IMAGE_FILE_UNAVAILABLE':
      return 'לא הצלחנו לקרוא את הקובץ שנבחר.';
    case 'UPLOAD_FAILED':
      return 'הדפדפן חסם את שליחת הקובץ לפני השמירה.';
    case 'UPLOAD_REJECTED':
      return 'האחסון דחה את הקובץ לפני השמירה.';
    case 'LOGO_FILE_MISSING':
      return 'הקובץ לא נשמר באחסון. בחרו אותו שוב.';
    case 'NOT_AUTHORIZED':
      return 'אין הרשאה לעדכן את הלוגו של העסק הזה.';
    case 'BUSINESS_INACTIVE':
      return 'העסק אינו פעיל, ולכן אי אפשר לשמור לוגו.';
    default:
      return action === 'remove'
        ? 'לא הצלחנו להסיר את הלוגו. נסו שוב.'
        : 'לא הצלחנו לשמור את לוגו העסק. נסו שוב.';
  }
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  label: {
    color: TOKENS.colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  helper: {
    color: TOKENS.colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  row: {
    alignItems: 'center',
    flexDirection: flexDirection.row,
    gap: 12,
  },
  preview: {
    backgroundColor: TOKENS.colors.subtleSurface,
    borderColor: TOKENS.colors.border,
    borderRadius: 16,
    borderWidth: 1,
    height: 72,
    width: 72,
  },
  fallback: {
    alignItems: 'center',
    backgroundColor: TOKENS.colors.primarySubtle,
    borderRadius: 16,
    height: 72,
    justifyContent: 'center',
    width: 72,
  },
  fallbackText: {
    color: TOKENS.colors.primary,
    fontSize: 28,
    fontWeight: '700',
  },
  actions: { flex: 1, gap: 8 },
  primary: {
    alignItems: 'center',
    backgroundColor: TOKENS.colors.primary,
    borderRadius: TOKENS.radii.md,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
  },
  primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  secondary: {
    alignItems: 'center',
    backgroundColor: TOKENS.colors.elevatedSurface,
    borderColor: TOKENS.colors.borderStrong,
    borderRadius: TOKENS.radii.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
  },
  secondaryText: {
    color: TOKENS.colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    color: TOKENS.colors.danger,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  pressed: { opacity: 0.92 },
  disabled: { opacity: 0.6 },
});
