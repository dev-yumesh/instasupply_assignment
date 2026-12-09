import { Platform } from "react-native";
import { Stack } from "expo-router";
import { colors } from "../../src/theme";

export default function DriverLayout() {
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
      <Stack.Screen name="deliveries" options={{ headerShown: false }} />
      <Stack.Screen name="delivery/[id]" options={{ title: "Delivery" }} />
      <Stack.Screen name="profile" options={{ title: "Account" }} />
    </Stack>
  );
}
