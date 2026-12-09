import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useLiveQuery } from "../../../src/hooks/useLiveQuery";
import { useDriverLocation } from "../../../src/hooks/useDriverLocation";
import { fetchOrder } from "../../../src/hooks/queries";
import { callFunction, errorMessage } from "../../../src/lib/api";
import { formatMoney, formatWhen, formatDeliverBy, orderStatusTone, shortId } from "../../../src/lib/format";
import { one } from "../../../src/lib/types";
import { Card } from "../../../src/components/ui/Card";
import { Button } from "../../../src/components/ui/Button";
import { StatusPill } from "../../../src/components/ui/StatusPill";
import { InlineAlert } from "../../../src/components/ui/InlineAlert";
import { SkeletonList } from "../../../src/components/ui/Skeleton";
import { EmptyState } from "../../../src/components/ui/EmptyState";
import { Timeline } from "../../../src/components/Timeline";
import { DeliveryMap } from "../../../src/components/DeliveryMap";
import { ExpandableMapScroll } from "../../../src/components/ExpandableMapScroll";
import { colors, spacing, type } from "../../../src/theme";

const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }) : undefined;

export default function OrderDetail() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const insets = useSafeAreaInsets();
  const { data: order, loading, reload } = useLiveQuery(`order:${id}`, () => fetchOrder(id), [
    { table: "orders", filter: `id=eq.${id}` },
    { table: "deliveries", filter: `order_id=eq.${id}` },
  ]);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const delivery = one(order?.deliveries);
  const payment = one(order?.payments);
  const onTheWay = order?.status === "picked_up" && delivery?.status === "picked_up";
  const driverLoc = useDriverLocation(delivery?.id ?? null, onTheWay);

  if (!order) {
    return (
      <View style={[styles.root, { padding: spacing.xl }]}>
        {loading ? <SkeletonList count={3} height={140} /> : <EmptyState icon="receipt-outline" title="Order not found" />}
      </View>
    );
  }

  const tone = orderStatusTone(order.status, payment?.status);
  const canCancel =
    order.status === "pending_payment" ||
    (order.status === "paid" && (!delivery || delivery.status === "unassigned" || delivery.status === "assigned"));

  function confirmCancel() {
    const paid = order!.status !== "pending_payment";
    Alert.alert(
      "Cancel this order?",
      paid ? `You'll get a full refund of ${formatMoney(order!.total_cents)} to your card.` : "You won't be charged.",
      [
        { text: "Keep order", style: "cancel" },
        { text: "Cancel order", style: "destructive", onPress: doCancel },
      ],
    );
  }

  async function doCancel() {
    setCancelling(true);
    setError(null);
    try {
      const r = await callFunction<{ outcome: string }>("cancel-order", { order_id: order!.id });
      setNotice(
        r.outcome === "refunded"
          ? "Order cancelled. Your refund is on its way and usually appears in 5–10 business days."
          : r.outcome === "refund_pending"
            ? "Order cancelled. We're processing your refund."
            : "Order cancelled.",
      );
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCancelling(false);
    }
  }

  const ended = order.status === "cancelled" || order.status === "expired";
  const steps = ended
    ? [
        { label: "Order placed", detail: time(order.created_at), done: true },
        {
          label: order.status === "expired" ? "Payment not completed" : "Order cancelled",
          detail: payment?.status === "refunded" ? "Refunded to your card" : payment?.status === "refund_pending" ? "Refund in progress" : undefined,
          done: true,
        },
      ]
    : [
        { label: "Order placed", detail: time(order.created_at), done: true },
        {
          label: "Payment confirmed",
          detail: time(order.paid_at),
          done: order.status !== "pending_payment",
          current: order.status === "pending_payment",
        },
        {
          label: delivery?.driver_name ? `${delivery.driver_name} is picking it up` : "Assigning a driver",
          detail: delivery?.status === "unassigned" ? "All drivers are busy. Hang tight." : time(delivery?.assigned_at),
          done: !!delivery && delivery.status !== "unassigned",
          current: order.status === "paid",
        },
        { label: "On the way", detail: time(delivery?.picked_up_at), done: !!delivery?.picked_up_at, current: onTheWay },
        { label: "Delivered", detail: time(delivery?.delivered_at), done: order.status === "delivered" },
      ];

  const liveText = driverLoc ? `Live · updated ${time(driverLoc.updated_at)}` : "Waiting for the driver's location…";
  const deliverBy = delivery?.deliver_by ?? order.deliver_by;
  const driverPoint = driverLoc ? { latitude: driverLoc.lat, longitude: driverLoc.lng } : null;
  const dropoffPoint =
    order.delivery_lat != null && order.delivery_lng != null
      ? { latitude: order.delivery_lat, longitude: order.delivery_lng }
      : null;

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: `Order ${shortId(order.id)}` }} />
      <ExpandableMapScroll
        enabled={onTheWay}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />
        }
        header={
          <>
            {notice ? <InlineAlert tone="success" message={notice} /> : null}
            {error ? <InlineAlert message={error} /> : null}

            {order.status === "pending_payment" && fresh ? (
              <Animated.View entering={FadeIn} exiting={FadeOut}>
                <Card style={styles.confirming}>
                  <ActivityIndicator color={colors.brand} />
                  <View style={{ flex: 1 }}>
                    <Text style={type.bodyStrong}>Confirming your payment</Text>
                    <Text style={type.small}>This usually takes a few seconds.</Text>
                  </View>
                </Card>
              </Animated.View>
            ) : null}
          </>
        }
        renderMap={(expanded) => (
          <DeliveryMap
            fill
            fitKey={expanded}
            // keep the pins clear of the close button and the status card
            edgePadding={expanded ? { top: 90, right: 60, bottom: 180, left: 60 } : undefined}
            driver={driverPoint}
            dropoff={dropoffPoint}
          />
        )}
        caption={
          <View style={styles.mapCaption}>
            <View style={styles.liveDot} />
            <Text style={[type.caption, { flex: 1 }]}>{liveText}</Text>
            <Text style={type.small}>Pull down or tap to expand</Text>
          </View>
        }
        expandedFooter={
          <Card style={styles.mapCard}>
            <Text style={type.heading} numberOfLines={1}>
              {delivery?.driver_name ? `${delivery.driver_name} is on the way` : "Your driver is on the way"}
            </Text>
            <View style={styles.mapCaption}>
              <View style={styles.liveDot} />
              <Text style={type.caption}>{liveText}</Text>
            </View>
            {deliverBy ? (
              <View style={styles.mapCardRow}>
                <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                <Text style={type.caption}>Arriving {formatDeliverBy(deliverBy).replace(/^Today/, "today")}</Text>
              </View>
            ) : null}
          </Card>
        }
      >
        <Animated.View layout={LinearTransition}>
          <Card style={styles.block}>
            <View style={styles.headRow}>
              <Text style={type.heading}>Status</Text>
              <StatusPill {...tone} />
            </View>
            <Timeline steps={steps} />
          </Card>

          <Card style={styles.block}>
            <Text style={[type.heading, styles.blockTitle]}>Items</Text>
            {(order.order_items ?? []).map((i) => (
              <View key={i.id} style={styles.item}>
                <Text style={styles.itemEmoji}>{i.emoji}</Text>
                <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>
                  {i.qty}× {i.product_name}
                </Text>
                <Text style={type.bodyStrong}>{formatMoney(i.line_total_cents)}</Text>
              </View>
            ))}
            <View style={styles.divider} />
            <Row label="Subtotal" value={formatMoney(order.subtotal_cents)} />
            <Row label="Delivery" value={order.delivery_fee_cents === 0 ? "Free" : formatMoney(order.delivery_fee_cents)} />
            <Row label="Total" value={formatMoney(order.total_cents)} strong />
          </Card>

          <Card style={styles.block}>
            <Text style={[type.heading, styles.blockTitle]}>Delivery</Text>
            {order.supplier ? (
              <View style={styles.addressRow}>
                <Ionicons name="storefront-outline" size={18} color={colors.textMuted} />
                <Text style={[type.body, { flex: 1 }]}>From {order.supplier.name}</Text>
              </View>
            ) : null}
            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={18} color={colors.textMuted} />
              <Text style={[type.body, { flex: 1 }]}>{order.delivery_address}</Text>
            </View>
            {(delivery?.deliver_by ?? order.deliver_by) && !["delivered", "cancelled", "expired"].includes(order.status) ? (
              <View style={styles.addressRow}>
                <Ionicons name="time-outline" size={18} color={colors.textMuted} />
                <Text style={[type.body, { flex: 1 }]}>{formatDeliverBy((delivery?.deliver_by ?? order.deliver_by)!)}</Text>
              </View>
            ) : null}
            {order.site_notes ? (
              <View style={styles.addressRow}>
                <Ionicons name="document-text-outline" size={18} color={colors.textMuted} />
                <Text style={[type.body, { flex: 1, color: colors.textMuted }]}>{order.site_notes}</Text>
              </View>
            ) : null}
            <Text style={[type.small, { marginTop: spacing.sm }]}>Placed {formatWhen(order.created_at)}</Text>
          </Card>

          {canCancel ? (
            <Button
              title="Cancel order"
              variant="danger"
              icon="close-circle-outline"
              onPress={confirmCancel}
              loading={cancelling}
              style={styles.cancel}
            />
          ) : null}
        </Animated.View>
      </ExpandableMapScroll>
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={strong ? type.bodyStrong : [type.body, { color: colors.textMuted }]}>{label}</Text>
      <Text style={strong ? type.heading : type.body}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingTop: spacing.sm },
  confirming: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.lg },
  mapCard: { gap: spacing.xs },
  mapCardRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.xs },
  mapCaption: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  block: { marginBottom: spacing.lg },
  blockTitle: { marginBottom: spacing.md },
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.lg },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 6 },
  itemEmoji: { fontSize: 20 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.md },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  addressRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginBottom: spacing.sm },
  cancel: { marginTop: spacing.sm },
});
