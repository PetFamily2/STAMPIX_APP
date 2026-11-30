import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';

import { flexDirection, rtlCenterText, selfStart } from '@/lib/rtl';
import { actionButtonUsesMutedSurface } from '@/lib/ui/actionButtonVisual';

export type ActionButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'lifecycle';

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ActionButtonVariant;
  icon?: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  testID?: string;
};

const ACTIVITY_COLORS: Record<ActionButtonVariant, string> = {
  primary: '#FFFFFF',
  secondary: '#1D4ED8',
  success: '#FFFFFF',
  lifecycle: '#9F1239',
};

/**
 * Android-safe action button: the Pressable owns interaction only, while a
 * non-collapsable child owns every visible part of the pill.
 */
export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  loading = false,
  fullWidth = false,
  accessibilityLabel,
  style,
  labelStyle,
  testID,
}: ActionButtonProps) {
  const isDisabled = disabled || loading;
  const muted = actionButtonUsesMutedSurface(disabled, loading);

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      hitSlop={2}
      testID={testID}
      style={({ pressed }) => [
        styles.pressable,
        fullWidth ? styles.fullWidth : styles.compact,
        pressed && !isDisabled
          ? Platform.OS === 'web'
            ? styles.pressedWeb
            : styles.pressed
          : null,
        style,
      ]}
    >
      <View
        collapsable={false}
        pointerEvents="none"
        style={[
          styles.surface,
          fullWidth ? styles.fullWidth : null,
          styles[variant],
          Platform.OS === 'web' && variant === 'primary'
            ? styles.primaryWeb
            : null,
          Platform.OS === 'web' ? styles.surfaceWeb : null,
          muted ? styles[`${variant}Disabled`] : null,
        ]}
      >
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color={ACTIVITY_COLORS[variant]} />
          ) : (
            (icon ?? null)
          )}
          <Text
            maxFontSizeMultiplier={1.4}
            style={[
              styles.label,
              styles[`${variant}Label`],
              muted ? styles[`${variant}LabelDisabled`] : null,
              labelStyle,
            ]}
          >
            {label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    minHeight: 48,
    justifyContent: 'center',
  },
  compact: {
    alignSelf: selfStart,
  },
  fullWidth: {
    width: '100%',
  },
  surface: {
    minHeight: 48,
    minWidth: 132,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexDirection: flexDirection.row,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  primary: {
    borderColor: '#2F6BFF',
    backgroundColor: '#2F6BFF',
  },
  primaryWeb: {
    borderColor: '#1230A8',
    backgroundColor: '#1230A8',
  },
  surfaceWeb: {
    borderRadius: 12,
  },
  primaryDisabled: {
    borderColor: '#B7C3D6',
    backgroundColor: '#D5DCE8',
  },
  secondary: {
    borderColor: '#AFC8F5',
    backgroundColor: '#FFFFFF',
    ...(Platform.OS === 'web' ? { borderColor: '#1230A8' } : null),
  },
  secondaryDisabled: {
    borderColor: '#CBD5E1',
    backgroundColor: '#F1F5F9',
  },
  success: {
    borderColor: '#15803D',
    backgroundColor: '#15803D',
  },
  successDisabled: {
    borderColor: '#B7C3D6',
    backgroundColor: '#D5DCE8',
  },
  lifecycle: {
    borderColor: '#FDA4AF',
    backgroundColor: '#FFF1F2',
  },
  lifecycleDisabled: {
    borderColor: '#D8DEE8',
    backgroundColor: '#F1F5F9',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.99 }],
  },
  pressedWeb: {
    opacity: 0.92,
  },
  label: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    textAlign: 'center',
    ...rtlCenterText,
    ...(Platform.OS === 'web' ? { fontFamily: 'Heebo' } : null),
  },
  primaryLabel: {
    color: '#FFFFFF',
  },
  primaryLabelDisabled: {
    color: '#334155',
  },
  secondaryLabel: {
    color: Platform.OS === 'web' ? '#1230A8' : '#1D4ED8',
  },
  secondaryLabelDisabled: {
    color: '#64748B',
  },
  successLabel: {
    color: '#FFFFFF',
  },
  successLabelDisabled: {
    color: '#334155',
  },
  lifecycleLabel: {
    color: '#9F1239',
  },
  lifecycleLabelDisabled: {
    color: '#64748B',
  },
});
