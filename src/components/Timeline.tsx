import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing, type } from "../theme";

export type Step = { label: string; detail?: string; done: boolean; current?: boolean };

export function Timeline({ steps }: { steps: Step[] }) {
  return (
    <View>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <Animated.View key={s.label} layout={LinearTransition} style={styles.row}>
            <View style={styles.rail}>
              <Animated.View
                key={`${s.done}-${s.current}`}
                entering={FadeIn.duration(250)}
                style={[
                  styles.dot,
                  s.done && styles.dotDone,
                  s.current && !s.done && styles.dotCurrent,
                ]}
              >
                {s.done ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
              </Animated.View>
              {!last ? <View style={[styles.line, s.done && styles.lineDone]} /> : null}
            </View>
            <View style={[styles.text, !last && { paddingBottom: spacing.lg }]}>
              <Text style={[type.bodyStrong, !s.done && !s.current && { color: colors.textSubtle }]}>{s.label}</Text>
              {s.detail ? <Text style={type.small}>{s.detail}</Text> : null}
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  rail: { width: 28, alignItems: "center" },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  dotDone: { backgroundColor: colors.brand, borderColor: colors.brand },
  dotCurrent: { borderColor: colors.brand, borderWidth: 6 },
  line: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
  lineDone: { backgroundColor: colors.brand },
  text: { flex: 1, marginLeft: spacing.md, marginTop: -1 },
});
