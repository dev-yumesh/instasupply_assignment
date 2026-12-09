import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing, type } from "../../theme";

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message?: string;
  action?: ReactNode;
};

export function EmptyState({ icon, title, message, action }: Props) {
  return (
    <Animated.View entering={FadeInDown.duration(300)} style={styles.wrap}>
      <View style={styles.badge}>
        <Ionicons name={icon} size={30} color={colors.brand} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", paddingHorizontal: spacing.xxxl, paddingVertical: spacing.xxxl * 1.5 },
  badge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  title: { ...type.heading, textAlign: "center" },
  message: { ...type.body, color: colors.textMuted, textAlign: "center", marginTop: spacing.sm },
  action: { marginTop: spacing.xl, alignSelf: "stretch" },
});
