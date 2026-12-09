import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { supabase } from "../lib/supabase";
import { kv } from "../lib/secure-storage";

const TOKEN_KEY = "push.token";

// Show notifications while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function ensureAndroidChannels() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("deliveries", {
    name: "New deliveries",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: "#0E7C66",
    sound: "default",
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync("orders", {
    name: "Order updates",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
  });
}

/** Asks for permission, gets the Expo push token and stores it against the signed-in user. */
export async function registerForPush(): Promise<string | null> {
  if (!Device.isDevice) return null; // simulators/emulators can't receive remote push
  await ensureAndroidChannels();

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") {
    ({ status } = await Notifications.requestPermissionsAsync());
  }
  if (status !== "granted") return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc("register_push_token", {
    p_token: token,
    p_platform: Platform.OS === "ios" ? "ios" : "android",
  });
  if (error) return null;
  await kv.set(TOKEN_KEY, token);
  return token;
}

export async function unregisterPush() {
  const token = await kv.get(TOKEN_KEY);
  if (!token) return;
  await supabase.rpc("unregister_push_token", { p_token: token });
  await kv.remove(TOKEN_KEY);
}

/** Turns a notification's data payload into an in-app route. */
export function routeForNotification(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  const id = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  if (data.type === "delivery" && id(data.deliveryId)) return `/delivery/${data.deliveryId}`;
  if (data.type === "order" && id(data.orderId)) return `/order/${data.orderId}`;
  return null;
}
