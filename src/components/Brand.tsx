import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing, type } from "../theme";

export function AuthHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <Animated.View entering={FadeInDown.duration(380)} style={styles.wrap}>
      <View style={styles.mark}>
        <Ionicons name="flash" size={24} color="#FFFFFF" />
      </View>
      <Text style={styles.brand}>InstaSupply</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.xxl, marginTop: spacing.xl },
  mark: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  brand: { ...type.caption, color: colors.brand, fontWeight: "700", letterSpacing: 0.4, marginBottom: spacing.xl },
  title: { ...type.display },
  subtitle: { ...type.body, color: colors.textMuted, marginTop: spacing.sm },
});
