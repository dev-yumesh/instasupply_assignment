import { Platform } from "react-native";
import { Stack } from "expo-router";
import { useAuth } from "../../src/providers/AuthProvider";
import { colors } from "../../src/theme";

export default function AuthLayout() {
  const { session } = useAuth();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: Platform.OS === "android" ? "slide_from_right" : "default",
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="verify" options={{ gestureEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}
