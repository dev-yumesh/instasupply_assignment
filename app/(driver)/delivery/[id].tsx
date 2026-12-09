import { useState } from "react";
import { Alert, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useLiveQuery } from "../../../src/hooks/useLiveQuery";
import { fetchDelivery } from "../../../src/hooks/queries";
import { useDriverLocation } from "../../../src/hooks/useDriverLocation";
import { readBattery, LOW_BATTERY } from "../../../src/hooks/useBattery";
import { supabase } from "../../../src/lib/supabase";
import { deliveryStatusTone, formatDeliverBy, shortId } from "../../../src/lib/format";
import { requestTrackingPermission, startTracking, stopTracking } from "../../../src/tasks/location-task";
import { Card } from "../../../src/components/ui/Card";
import { Button } from "../../../src/components/ui/Button";
import { BottomBar } from "../../../src/components/ui/Screen";
import { StatusPill } from "../../../src/components/ui/StatusPill";
import { InlineAlert } from "../../../src/components/ui/InlineAlert";
import { SkeletonList } from "../../../src/components/ui/Skeleton";
import { EmptyState } from "../../../src/components/ui/EmptyState";
import { BatteryBanner } from "../../../src/components/BatteryBanner";
import { DeliveryMap } from "../../../src/components/DeliveryMap";
import { colors, spacing, type } from "../../../src/theme";

/** Asks before starting when the battery is under 20% or low-power mode is on. */
async function confirmBattery(): Promise<boolean> {
  const b = await readBattery();
  if (!b) return true;
  const low = b.level >= 0 && b.level < LOW_BATTERY && !b.isCharging;
  if (!low && !b.isLowPowerMode) return true;
  const pct = Math.round(b.level * 100);
  return new Promise((resolve) =>
    Alert.alert(
      low ? `Battery at ${pct}%` : "Low Power Mode is on",
      low
        ? "Your battery is below 20%. If your phone dies, the customer can no longer track you. Plug in before you go, if you can."
        : "Low Power Mode can delay location updates to the customer.",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Start anyway", onPress: () => resolve(true) },
      ],
    ),
  );
}

export default function DeliveryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: d, loading, reload } = useLiveQuery(`delivery:${id}`, () => fetchDelivery(id), [
    { table: "deliveries", filter: `id=eq.${id}` },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const myLoc = useDriverLocation(d?.id ?? null, d?.status === "picked_up");

  if (!d) {
    return (
      <View style={[styles.root, { padding: spacing.xl }]}>
        {loading ? <SkeletonList count={3} height={140} /> : <EmptyState icon="cube-outline" title="Delivery not found" />}
      </View>
    );
  }

  const tone = deliveryStatusTone(d.status);
  const dropoff = d.dropoff_lat != null && d.dropoff_lng != null ? { latitude: d.dropoff_lat, longitude: d.dropoff_lng } : null;
  const pickup = d.pickup_lat != null && d.pickup_lng != null ? { latitude: d.pickup_lat, longitude: d.pickup_lng } : null;
  const active = d.status === "assigned" || d.status === "picked_up";

  async function advance(next: "picked_up" | "delivered") {
    setError(null);
    setWarning(null);
    if (next === "picked_up") {
      if (!(await confirmBattery())) return;
      const perm = await requestTrackingPermission();
      if (perm === "denied") {
        setError("Location access is needed so the customer can follow the delivery. Enable it in Settings.");
        return;
      }
      if (perm === "foreground-only") {
        setWarning(
          Platform.OS === "ios"
            ? "Set location access to \"Always\" in Settings so tracking continues when the app is in the background."
            : "Allow location \"All the time\" in Settings so tracking continues when the app is in the background.",
        );
      }
    }

    setBusy(true);
    const { error: e } = await supabase.rpc("driver_advance_delivery", { p_delivery: d!.id, p_status: next });
    if (e) {
      setBusy(false);
      setError(e.message === "invalid_transition" ? "This delivery was updated elsewhere. Pull to refresh." : "Couldn't update the delivery. Please try again.");
      reload();
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (next === "picked_up") await startTracking(d!.id).catch(() => setWarning("Live location couldn't start. Check location permissions."));
    else await stopTracking();
    await reload();
    setBusy(false);
  }

  function openNavigation(address: string, point: { latitude: number; longitude: number } | null) {
    const q = encodeURIComponent(address);
    const url = point
      ? Platform.select({
          ios: `maps://?daddr=${point.latitude},${point.longitude}`,
          default: `google.navigation:q=${point.latitude},${point.longitude}`,
        })
      : Platform.select({ ios: `maps://?daddr=${q}`, default: `geo:0,0?q=${q}` });
    Linking.openURL(url!).catch(() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`));
  }

  const action =
    d.status === "assigned" ? (
      <Button title="Materials picked up · start delivery" icon="cube" onPress={() => advance("picked_up")} loading={busy} />
    ) : d.status === "picked_up" ? (
      <Button title="Mark as delivered" icon="checkmark-done" onPress={() => advance("delivered")} loading={busy} />
    ) : null;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.brand} colors={[colors.brand]} />}
        showsVerticalScrollIndicator={false}
      >
        {d.status === "assigned" || d.status === "picked_up" ? <BatteryBanner /> : null}
        {error ? <InlineAlert message={error} /> : null}
        {warning ? <InlineAlert tone="warning" message={warning} /> : null}
        {d.status === "cancelled" ? (
          <InlineAlert tone="info" title="Order cancelled" message="The customer cancelled this order. No need to deliver it." />
        ) : null}

        <Animated.View entering={FadeInDown.duration(300)} layout={LinearTransition}>
          {d.status === "picked_up" || d.status === "assigned" ? (
            <View style={styles.mapBlock}>
              <DeliveryMap
                driver={myLoc ? { latitude: myLoc.lat, longitude: myLoc.lng } : null}
                dropoff={dropoff}
                pickup={d.status === "assigned" ? pickup : null}
                height={220}
              />
              {d.status === "picked_up" ? (
                <View style={styles.sharing}>
                  <View style={styles.liveDot} />
                  <Text style={type.caption}>Sharing your live location with the customer</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <Card style={styles.block}>
            <View style={styles.headRow}>
              <Text style={type.small}>Order {shortId(d.order_id)}</Text>
              <StatusPill {...tone} />
            </View>
            <Text style={type.title}>{d.customer_name || "Customer"}</Text>
            {d.deliver_by && active ? (
              <View style={styles.due}>
                <Ionicons name="time-outline" size={16} color={colors.brandDark} />
                <Text style={styles.dueText}>Deliver {formatDeliverBy(d.deliver_by).replace(/^Today/, "today")}</Text>
              </View>
            ) : null}

            {d.pickup_name ? (
              <Stop
                icon="storefront"
                label="Pick up"
                title={d.pickup_name}
                address={d.pickup_address ?? ""}
                done={d.status !== "assigned"}
                current={d.status === "assigned"}
                onNavigate={active && d.pickup_address ? () => openNavigation(d.pickup_address!, pickup) : undefined}
              />
            ) : null}
            <Stop
              icon="construct"
              label="Drop off at jobsite"
              title={d.dropoff_address}
              done={d.status === "delivered"}
              current={d.status === "picked_up" || !d.pickup_name}
              onNavigate={active ? () => openNavigation(d.dropoff_address, dropoff) : undefined}
              last
            />
          </Card>

          {d.site_notes ? (
            <Card style={[styles.block, styles.notes]}>
              <View style={styles.notesHead}>
                <Ionicons name="document-text" size={18} color={colors.warning} />
                <Text style={type.bodyStrong}>Site notes</Text>
              </View>
              <Text style={type.body}>{d.site_notes}</Text>
            </Card>
          ) : null}

          <Card style={styles.block}>
            <Text style={[type.heading, { marginBottom: spacing.sm }]}>
              Materials · {d.item_count} item{d.item_count === 1 ? "" : "s"}
            </Text>
            {d.items_summary.split(", ").map((line) => (
              <Text key={line} style={[type.body, styles.itemLine]}>
                {line}
              </Text>
            ))}
          </Card>
        </Animated.View>
      </ScrollView>
      {action ? <BottomBar>{action}</BottomBar> : null}
    </View>
  );
}

function Stop({
  icon,
  label,
  title,
  address,
  done,
  current,
  onNavigate,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  title: string;
  address?: string;
  done: boolean;
  current: boolean;
  onNavigate?: () => void;
  last?: boolean;
}) {
  const tint = done ? colors.success : current ? colors.brand : colors.textSubtle;
  return (
    <View style={styles.stop}>
      <View style={styles.rail}>
        <View style={[styles.stopDot, { backgroundColor: tint }]}>
          <Ionicons name={done ? "checkmark" : icon} size={14} color="#FFFFFF" />
        </View>
        {!last ? <View style={styles.railLine} /> : null}
      </View>
      <View style={styles.stopBody}>
        <Text style={type.small}>{label}</Text>
        <Text style={[type.bodyStrong, done && { color: colors.textMuted }]}>{title}</Text>
        {address ? <Text style={type.small}>{address}</Text> : null}
      </View>
      {onNavigate && !done ? (
        <Pressable
          onPress={onNavigate}
          hitSlop={8}
          style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel={`Navigate to ${title}`}
        >
          <Ionicons name="navigate-circle" size={32} color={colors.brand} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  mapBlock: { marginBottom: spacing.lg },
  sharing: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  block: { marginBottom: spacing.lg },
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  due: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: colors.brandSoft,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    marginTop: spacing.sm,
  },
  dueText: { color: colors.brandDark, fontWeight: "700", fontSize: 13 },
  stop: { flexDirection: "row", marginTop: spacing.lg },
  rail: { alignItems: "center", width: 28, marginRight: spacing.md },
  stopDot: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  railLine: { flex: 1, width: 2, backgroundColor: colors.border, marginTop: 4, marginBottom: -spacing.lg },
  stopBody: { flex: 1, gap: 2 },
  navBtn: { justifyContent: "center", paddingLeft: spacing.sm },
  notes: { backgroundColor: colors.warningSoft, borderColor: colors.warningSoft },
  notesHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: spacing.sm },
  itemLine: { paddingVertical: 3, color: colors.textMuted },
});
