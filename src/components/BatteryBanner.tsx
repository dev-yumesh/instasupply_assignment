import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutUp } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useBattery } from "../hooks/useBattery";
import { colors, radius, spacing, type } from "../theme";

/** Warns the driver when the battery is under 20% or low-power mode is on. Hidden otherwise. */
export function BatteryBanner() {
  const { isLow, percent, isLowPowerMode } = useBattery();
  if (!isLow && !isLowPowerMode) return null;

  const title = isLow ? `Battery at ${percent}%` : "Low Power Mode is on";
  const message = isLow
    ? "Charge your phone before starting a delivery. Live tracking stops if your phone dies."
    : "Location updates may slow down. Turn it off for accurate live tracking.";

  return (
    <Animated.View entering={FadeInDown.duration(250)} exiting={FadeOutUp.duration(200)} style={styles.wrap} accessibilityRole="alert">
      <Ionicons name={isLow ? "battery-dead" : "leaf-outline"} size={22} color={colors.warning} />
      <View style={{ flex: 1 }}>
        <Text style={[type.bodyStrong, { color: colors.warning }]}>{title}</Text>
        <Text style={[type.caption, { color: colors.warning }]}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
});
