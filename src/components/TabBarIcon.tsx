import type { ColorValue } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export function tabIcon(name: keyof typeof Ionicons.glyphMap, active: keyof typeof Ionicons.glyphMap) {
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? active : name} color={color as string} size={size ?? 24} />
  );
}
