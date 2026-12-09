import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import * as Notifications from "expo-notifications";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { StripeProvider } from "@stripe/stripe-react-native";
import { AuthProvider, useAuth } from "../src/providers/AuthProvider";
import { CartProvider } from "../src/providers/CartProvider";
import { registerForPush, routeForNotification, unregisterPush } from "../src/notifications/push";
import { stopTracking } from "../src/tasks/location-task";
import { colors } from "../src/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
          <StripeProvider
            publishableKey={process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ""}
            urlScheme="instasupply"
          >
            <AuthProvider>
              <CartProvider>
                <StatusBar style="dark" />
                <RootNavigator />
              </CartProvider>
            </AuthProvider>
          </StripeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const { ready, session, profile, verified, loadingUser, registerSignOutHook } = useAuth();
  const router = useRouter();
  const signedIn = !!session && verified && !!profile;
  const isCustomer = signedIn && profile?.role === "customer";
  const isDriver = signedIn && profile?.role === "driver";
  const settled = ready && !loadingUser;

  useEffect(() => {
    if (settled) SplashScreen.hideAsync().catch(() => {});
  }, [settled]);

  // Push token lives only while fully signed in.
  useEffect(() => {
    if (!signedIn) return;
    registerForPush().catch(() => {});
    return registerSignOutHook(async () => {
      await unregisterPush();
      await stopTracking();
    });
  }, [signedIn, registerSignOutHook]);

  // Tapping a notification opens the matching screen: app open, in background, or cold start.
  const handled = useRef<string | null>(null);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !response) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const route = routeForNotification(response.notification.request.content.data);
    if (!route) return;
    const forRole =
      (route.startsWith("/delivery/") && isDriver) || (route.startsWith("/order/") && isCustomer);
    if (forRole) {
      // let the role stack mount first on cold start
      setTimeout(() => router.push(route as never), 50);
    }
    Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
  }, [response, signedIn, isDriver, isCustomer, router]);

  if (!settled) return null;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: Platform.OS === "android" ? "fade_from_bottom" : "fade",
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={isCustomer}>
        <Stack.Screen name="(customer)" />
      </Stack.Protected>
      <Stack.Protected guard={isDriver}>
        <Stack.Screen name="(driver)" />
      </Stack.Protected>
    </Stack>
  );
}
