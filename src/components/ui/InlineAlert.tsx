import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, type } from "../../theme";

type Tone = "error" | "warning" | "info" | "success";

const tones: Record<Tone, { fg: string; bg: string; icon: keyof typeof Ionicons.glyphMap }> = {
  error: { fg: colors.danger, bg: colors.dangerSoft, icon: "alert-circle" },
  warning: { fg: colors.warning, bg: colors.warningSoft, icon: "warning" },
  info: { fg: colors.info, bg: colors.infoSoft, icon: "information-circle" },
  success: { fg: colors.success, bg: colors.successSoft, icon: "checkmark-circle" },
};

export function InlineAlert({ tone = "error", title, message }: { tone?: Tone; title?: string; message: string }) {
  const t = tones[tone];
  return (
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOutUp.duration(160)}
      layout={LinearTransition}
      style={[styles.wrap, { backgroundColor: t.bg }]}
      accessibilityRole="alert"
    >
      <Ionicons name={t.icon} size={20} color={t.fg} style={styles.icon} />
      <View style={styles.body}>
        {title ? <Text style={[styles.title, { color: t.fg }]}>{title}</Text> : null}
        <Text style={[styles.message, { color: t.fg }]}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  icon: { marginRight: spacing.sm, marginTop: 1 },
  body: { flex: 1 },
  title: { ...type.bodyStrong, marginBottom: 2 },
  message: { ...type.caption, lineHeight: 18 },
});
