import { StyleSheet, Text } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { radius, spacing } from "../../theme";

export function StatusPill({ label, fg, bg }: { label: string; fg: string; bg: string }) {
  return (
    // keyed by label so a status change fades in the new pill
    <Animated.View key={label} entering={FadeIn.duration(220)} style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.text, { color: fg }]}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md - 2,
    paddingVertical: 4,
  },
  text: { fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },
});
