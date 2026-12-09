import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useAuth } from "../../src/providers/AuthProvider";
import { useLiveQuery } from "../../src/hooks/useLiveQuery";
import { fetchDriverDeliveries } from "../../src/hooks/queries";
import { supabase } from "../../src/lib/supabase";
import { deliveryStatusTone, formatWhen, formatTime } from "../../src/lib/format";
import type { Delivery } from "../../src/lib/types";
import { activeTrackedDelivery, startTracking, stopTracking } from "../../src/tasks/location-task";
import { StatusPill } from "../../src/components/ui/StatusPill";
import { SkeletonList } from "../../src/components/ui/Skeleton";
import { EmptyState } from "../../src/components/ui/EmptyState";
import { BatteryBanner } from "../../src/components/BatteryBanner";
import { colors, radius, shadow, spacing, type } from "../../src/theme";

export default function Deliveries() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const uid = profile?.id ?? null;
  const [online, setOnline] = useState(profile?.is_online ?? true);
  const [refreshing, setRefreshing] = useState(false);

  const { data, loading, reload } = useLiveQuery(
    uid ? `driver:${uid}` : null,
    () => fetchDriverDeliveries(uid!),
    [{ table: "deliveries", filter: `driver_id=eq.${uid}` }],
  );

  // Keep live tracking consistent with the server after app restarts.
  useEffect(() => {
    if (!data) return;
    const onTheWay = data.find((d) => d.status === "picked_up");
    activeTrackedDelivery().then((tracked) => {
      if (onTheWay && tracked !== onTheWay.id) startTracking(onTheWay.id).catch(() => {});
      if (!onTheWay && tracked) stopTracking().catch(() => {});
    });
  }, [data]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  async function toggleOnline(next: boolean) {
    setOnline(next);
    Haptics.selectionAsync().catch(() => {});
    const { error } = await supabase.rpc("driver_set_online", { p_online: next });
    if (error) setOnline(!next);
    else refreshProfile();
  }

  const active = (data ?? []).filter((d) => d.status === "assigned" || d.status === "picked_up");
  const past = (data ?? []).filter((d) => d.status === "delivered" || d.status === "cancelled");
  const sections = [
    ...(active.length ? [{ title: "Active", data: active }] : []),
    ...(past.length ? [{ title: "Earlier", data: past }] : []),
  ];

  const renderItem = ({ item, index }: { item: Delivery; index: number }) => {
    const tone = deliveryStatusTone(item.status);
    const isActive = item.status === "assigned" || item.status === "picked_up";
    return (
      <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 40).duration(280)} layout={LinearTransition}>
        <Pressable
          onPress={() => router.push({ pathname: "/delivery/[id]", params: { id: item.id } })}
          style={({ pressed }) => [styles.card, !isActive && styles.cardPast, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Delivery to ${item.dropoff_address}, ${tone.label}`}
        >
          <View style={styles.cardTop}>
            <StatusPill {...tone} />
            <Text style={type.small}>{formatWhen(item.assigned_at ?? item.created_at)}</Text>
          </View>
          <View style={styles.addressRow}>
            <Ionicons name="location" size={18} color={isActive ? colors.brand : colors.textSubtle} />
            <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={2}>
              {item.dropoff_address}
            </Text>
          </View>
          {item.pickup_name ? (
            <View style={styles.pickupRow}>
              <Ionicons name="storefront-outline" size={14} color={colors.textMuted} />
              <Text style={[type.caption, { flex: 1 }]} numberOfLines={1}>
                Pick up at {item.pickup_name}
              </Text>
            </View>
          ) : null}
          <Text style={[type.caption, styles.items]} numberOfLines={1}>
            {item.customer_name ? `${item.customer_name} · ` : ""}
            {item.item_count} item{item.item_count === 1 ? "" : "s"}
            {isActive && item.deliver_by ? ` · due ${formatTime(item.deliver_by)}` : ""}
          </Text>
          {isActive ? (
            <View style={styles.cta}>
              <Text style={styles.ctaText}>{item.status === "assigned" ? "Start pickup" : "Continue delivery"}</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.brand} />
            </View>
          ) : null}
        </Pressable>
      </Animated.View>
    );
  };

  return (
    <SectionList
      style={{ backgroundColor: colors.bg }}
      sections={sections}
      keyExtractor={(d) => d.id}
      renderItem={renderItem}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[styles.list, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl }]}
      ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
      renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
      ListHeaderComponent={
        <View>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={type.caption}>Hi {profile?.full_name?.split(" ")[0] ?? "there"}</Text>
              <Text style={styles.title}>Your deliveries</Text>
            </View>
            <Pressable
              onPress={() => router.push("/profile")}
              hitSlop={10}
              style={styles.accountBtn}
              accessibilityRole="button"
              accessibilityLabel="Account"
            >
              <Ionicons name="person-circle-outline" size={30} color={colors.text} />
            </Pressable>
          </View>

          <View style={[styles.status, online ? styles.statusOn : styles.statusOff]}>
            <View style={[styles.statusDot, { backgroundColor: online ? colors.success : colors.textSubtle }]} />
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong}>{online ? "You're online" : "You're offline"}</Text>
              <Text style={type.small}>{online ? "New deliveries are sent to you." : "Go online to receive deliveries."}</Text>
            </View>
            <Switch
              value={online}
              onValueChange={toggleOnline}
              trackColor={{ true: colors.brand, false: colors.borderStrong }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={colors.borderStrong}
              accessibilityLabel="Online"
            />
          </View>

          <BatteryBanner />
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <SkeletonList count={3} height={130} />
        ) : (
          <EmptyState
            icon="car-outline"
            title="No deliveries yet"
            message={online ? "We'll notify you as soon as an order is assigned to you." : "Go online to start receiving deliveries."}
          />
        )
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />}
      showsVerticalScrollIndicator={false}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: spacing.xl },
  header: { flexDirection: "row", alignItems: "center", marginBottom: spacing.lg },
  title: { ...type.title, fontSize: 26, marginTop: 2 },
  accountBtn: { padding: 4 },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.lg,
    borderWidth: 1,
  },
  statusOn: { backgroundColor: colors.successSoft, borderColor: "#BBF7D0" },
  statusOff: { backgroundColor: colors.surface, borderColor: colors.border },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  section: { ...type.caption, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: spacing.sm, marginTop: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow,
  },
  cardPast: { opacity: 0.8 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  addressRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  items: { marginTop: spacing.xs, marginLeft: 26 },
  pickupRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  ctaText: { flex: 1, color: colors.brand, fontWeight: "700", fontSize: 14 },
});
