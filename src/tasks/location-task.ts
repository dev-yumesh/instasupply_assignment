import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { supabase } from "../lib/supabase";
import { kv } from "../lib/secure-storage";
import { backgroundLocationOptions } from "./location-options";

export const LOCATION_TASK = "instasupply.driver-location";
const ACTIVE_KEY = "driver.activeDelivery";

type TaskData = { locations?: Location.LocationObject[] };

/**
 * Runs for every batch of location updates, in the foreground, in the background, and
 * (Android) in a headless JS runtime after the app was swiped away.
 */
TaskManager.defineTask<TaskData>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const deliveryId = await kv.get(ACTIVE_KEY);
  if (!deliveryId) return;

  const latest = data.locations[data.locations.length - 1];
  // getSession refreshes an expired access token, which matters after long background periods.
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return;

  const { error: rpcError } = await supabase.rpc("driver_update_location", {
    p_delivery: deliveryId,
    p_lat: latest.coords.latitude,
    p_lng: latest.coords.longitude,
    p_heading: latest.coords.heading ?? null,
    p_speed: latest.coords.speed ?? null,
  });

  // The delivery is no longer on the way (delivered/cancelled elsewhere): stop sharing.
  if (rpcError?.message === "not_on_the_way") {
    await stopTracking();
  }
});

export type TrackingPermission = "granted" | "foreground-only" | "denied";

export async function requestTrackingPermission(): Promise<TrackingPermission> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== "granted") return "denied";
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.status === "granted" ? "granted" : "foreground-only";
}

/** Starts sharing location for one delivery. Safe to call again for the same delivery. */
export async function startTracking(deliveryId: string) {
  await kv.set(ACTIVE_KEY, deliveryId);
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (!running) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, backgroundLocationOptions);
  }
  // Send one fix right away so the customer sees the driver immediately.
  const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  if (now) {
    await supabase.rpc("driver_update_location", {
      p_delivery: deliveryId,
      p_lat: now.coords.latitude,
      p_lng: now.coords.longitude,
      p_heading: now.coords.heading ?? null,
      p_speed: now.coords.speed ?? null,
    });
  }
}

export async function stopTracking() {
  await kv.remove(ACTIVE_KEY);
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => {});
}

export async function activeTrackedDelivery(): Promise<string | null> {
  return kv.get(ACTIVE_KEY);
}
