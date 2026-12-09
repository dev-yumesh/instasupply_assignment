import { Platform } from "react-native";
import { Stack } from "expo-router";
import { colors } from "../../src/theme";

export default function CustomerLayout() {
  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: "700" },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: colors.bg },
        animation: Platform.OS === "android" ? "slide_from_right" : "default",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="checkout"
        options={{ title: "Checkout", animation: Platform.OS === "android" ? "slide_from_bottom" : "default" }}
      />
      <Stack.Screen name="order/[id]" options={{ title: "Order" }} />
    </Stack>
  );
}
