import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition, ZoomIn } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { MAX_QTY } from "../lib/pricing";
import { colors, radius, spacing } from "../theme";

type Props = { qty: number; onAdd: () => void; onRemove: () => void; name: string };

/** "Add" pill that expands into − qty + once the item is in the cart. */
export function QuantityStepper({ qty, onAdd, onRemove, name }: Props) {
  const tap = (fn: () => void) => () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    fn();
  };

  if (qty === 0) {
    return (
      <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)} layout={LinearTransition}>
        <Pressable
          onPress={tap(onAdd)}
          hitSlop={8}
          style={({ pressed }) => [styles.add, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Add ${name} to cart`}
        >
          <Ionicons name="add" size={18} color={colors.brand} />
          <Text style={styles.addText}>Add</Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(100)}
      layout={LinearTransition}
      style={styles.stepper}
    >
      <Pressable
        onPress={tap(onRemove)}
        hitSlop={8}
        style={styles.btn}
        accessibilityRole="button"
        accessibilityLabel={`Remove one ${name}`}
      >
        <Ionicons name={qty === 1 ? "trash-outline" : "remove"} size={16} color="#FFFFFF" />
      </Pressable>
      <Animated.Text key={qty} entering={ZoomIn.duration(140)} style={styles.qty} accessibilityLabel={`${qty} in cart`}>
        {qty}
      </Animated.Text>
      <Pressable
        onPress={tap(onAdd)}
        disabled={qty >= MAX_QTY}
        hitSlop={8}
        style={[styles.btn, qty >= MAX_QTY && { opacity: 0.4 }]}
        accessibilityRole="button"
        accessibilityLabel={`Add one more ${name}`}
      >
        <Ionicons name="add" size={16} color="#FFFFFF" />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: spacing.md,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSoft,
  },
  pressed: { opacity: 0.7 },
  addText: { color: colors.brand, fontWeight: "700", fontSize: 14 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brand,
    borderRadius: radius.pill,
    height: 36,
    paddingHorizontal: 4,
  },
  btn: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  qty: { color: "#FFFFFF", fontWeight: "800", minWidth: 22, textAlign: "center", fontSize: 15 },
});
