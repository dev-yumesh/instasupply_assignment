import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLiveQuery } from "../../../src/hooks/useLiveQuery";
import { fetchMyOrders } from "../../../src/hooks/queries";
import { formatMoney, formatWhen, orderStatusTone, shortId } from "../../../src/lib/format";
import { one, type Order } from "../../../src/lib/types";
import { StatusPill } from "../../../src/components/ui/StatusPill";
import { SkeletonList } from "../../../src/components/ui/Skeleton";
import { EmptyState } from "../../../src/components/ui/EmptyState";
import { Button } from "../../../src/components/ui/Button";
import { colors, radius, shadow, spacing, type } from "../../../src/theme";

export default function Orders() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useAuth();
  const uid = profile?.id ?? null;
  const { data, loading, reload } = useLiveQuery(
    uid ? `orders:${uid}` : null,
    () => fetchMyOrders(uid!),
    [
      { table: "orders", filter: `customer_id=eq.${uid}` },
      { table: "deliveries", filter: `customer_id=eq.${uid}` },
    ],
  );
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const renderItem = ({ item, index }: { item: Order; index: number }) => {
    const tone = orderStatusTone(item.status, one(item.payments)?.status);
    const items = item.order_items ?? [];
    const live = item.status === "picked_up";
    return (
      <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 40).duration(280)} layout={LinearTransition}>
        <Pressable
          onPress={() => router.push({ pathname: "/order/[id]", params: { id: item.id } })}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Order ${shortId(item.id)}, ${tone.label}, ${formatMoney(item.total_cents)}`}
        >
          <View style={styles.top}>
            <Text style={styles.emojis} numberOfLines={1}>
              {items.slice(0, 5).map((i) => i.emoji).join(" ")}
            </Text>
            <StatusPill {...tone} />
          </View>
          <Text style={styles.summary} numberOfLines={1}>
            {items.map((i) => `${i.qty}× ${i.product_name}`).join(", ")}
          </Text>
          <View style={styles.bottom}>
            <Text style={type.small}>
              {shortId(item.id)} · {formatWhen(item.created_at)}
            </Text>
            <Text style={type.bodyStrong}>{formatMoney(item.total_cents)}</Text>
          </View>
          {live ? (
            <View style={styles.live}>
              <Ionicons name="navigate" size={14} color={colors.brand} />
              <Text style={styles.liveText}>Track your driver live</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.brand} />
            </View>
          ) : null}
        </Pressable>
      </Animated.View>
    );
  };

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={data ?? []}
      keyExtractor={(o) => o.id}
      renderItem={renderItem}
      contentContainerStyle={[styles.list, { paddingTop: insets.top + spacing.lg }]}
      ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
      ListHeaderComponent={<Text style={styles.title}>Your orders</Text>}
      ListEmptyComponent={
        loading ? (
          <SkeletonList count={3} height={120} />
        ) : (
          <EmptyState
            icon="receipt-outline"
            title="No orders yet"
            message="When you place an order, you can follow it here."
            action={<Button title="Start shopping" variant="secondary" onPress={() => router.navigate("/shop")} />}
          />
        )
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />}
      showsVerticalScrollIndicator={false}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl },
  title: { ...type.title, fontSize: 26, marginBottom: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  emojis: { fontSize: 22, flex: 1 },
  summary: { ...type.body, color: colors.textMuted, marginTop: spacing.sm },
  bottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.md },
  live: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  liveText: { flex: 1, color: colors.brand, fontWeight: "700", fontSize: 14 },
});
