import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { colors, spacing } from "../../theme";

/**
 * Scrollable form screen. Focused inputs are scrolled above the keyboard, and the content
 * respects the notch / status bar and the gesture bar or 3-button navigation bar.
 */
export function FormScreen({
  children,
  footer,
  topInset = true,
  contentStyle,
}: {
  children: ReactNode;
  /** Pinned to the bottom; rides up with the keyboard. */
  footer?: ReactNode;
  topInset?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView
        bottomOffset={footer ? 110 : 24}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: (topInset ? insets.top : 0) + spacing.xl, paddingBottom: footer ? spacing.xl : insets.bottom + spacing.xl },
          contentStyle,
        ]}
      >
        {children}
      </KeyboardAwareScrollView>
      {footer ? <BottomBar>{footer}</BottomBar> : null}
    </View>
  );
}

/**
 * Action bar pinned above the system navigation area (gesture pill or 3-button bar)
 * and lifted above the keyboard when it opens.
 */
export function BottomBar({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom - spacing.md }}>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm }, style]}>
        {children}
      </View>
    </KeyboardStickyView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl },
  bar: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.sm,
  },
});
