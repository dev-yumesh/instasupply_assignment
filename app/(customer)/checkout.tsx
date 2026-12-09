import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import * as Location from "expo-location";
import { useStripe } from "@stripe/stripe-react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCart } from "../../src/providers/CartProvider";
import { useAuth } from "../../src/providers/AuthProvider";
import { callFunction, errorMessage } from "../../src/lib/api";
import { formatDeliverBy, formatMoney } from "../../src/lib/format";
import { estimateDeliverBy, FREE_DELIVERY_FROM_CENTS } from "../../src/lib/pricing";
import { FormScreen } from "../../src/components/ui/Screen";
import { Card } from "../../src/components/ui/Card";
import { Button } from "../../src/components/ui/Button";
import { TextField } from "../../src/components/ui/TextField";
import { InlineAlert } from "../../src/components/ui/InlineAlert";
import { EmptyState } from "../../src/components/ui/EmptyState";
import { QuantityStepper } from "../../src/components/QuantityStepper";
import { colors, radius, spacing, type } from "../../src/theme";

type CreateOrderResponse = { order_id: string; total_cents: number; client_secret: string };

export default function Checkout() {
  const router = useRouter();
  const cart = useCart();
  const { profile } = useAuth();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = cart.subtotalCents + cart.deliveryFeeCents;
  const toFreeDelivery = FREE_DELIVERY_FROM_CENTS - cart.subtotalCents;
  const canPay = cart.count > 0 && address.trim().length >= 3 && !paying;

  async function useCurrentLocation() {
    setLocating(true);
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError("Location permission is off. You can type your address instead.");
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      const [place] = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
      if (place) {
        const line = [
          [place.streetNumber, place.street].filter(Boolean).join(" "),
          place.city,
          place.region,
        ]
          .filter(Boolean)
          .join(", ");
        if (line) setAddress(line);
      }
    } catch {
      setError("We couldn't get your location. Please type your address.");
    } finally {
      setLocating(false);
    }
  }

  async function pay() {
    if (!canPay) return;
    setPaying(true);
    setError(null);
    let orderId: string | null = null;
    try {
      // A typed address gets map coordinates from the phone's geocoder, so the jobsite pin
      // shows on the tracking map. If that fails the order still goes through without a pin.
      const point = coords ?? (await geocode(address.trim()));
      const order = await callFunction<CreateOrderResponse>("create-order", {
        items: cart.lines.map((l) => ({ product_id: l.product.id, qty: l.qty })),
        address: address.trim(),
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        site_notes: notes.trim() || null,
      });
      orderId = order.order_id;

      const init = await initPaymentSheet({
        merchantDisplayName: "InstaSupply",
        paymentIntentClientSecret: order.client_secret,
        defaultBillingDetails: { name: profile?.full_name || undefined },
        returnURL: "instasupply://stripe-redirect",
        appearance: {
          colors: { primary: colors.brand },
          shapes: { borderRadius: radius.md },
        },
      });
      if (init.error) throw new Error("Payment couldn't be started. Please try again.");

      const result = await presentPaymentSheet();
      if (result.error) {
        if (result.error.code === "Canceled") {
          abandon(orderId);
          return;
        }
        throw new Error(result.error.message);
      }

      // Paid on the client. The order is confirmed only when Stripe tells our server;
      // the order screen shows "Confirming payment" until then.
      cart.clear();
      router.replace({ pathname: "/order/[id]", params: { id: orderId, fresh: "1" } });
    } catch (e) {
      // Payment didn't go through (sheet failed to start, or failed). Don't leave an unpaid
      // order behind; the next tap on Pay creates a fresh one. If Stripe did capture the
      // money after all, the webhook sees the cancelled order and refunds it.
      if (orderId) abandon(orderId);
      setError(errorMessage(e));
    } finally {
      setPaying(false);
    }
  }

  if (cart.count === 0) {
    return (
      <View style={styles.empty}>
        <EmptyState
          icon="cart-outline"
          title="Your cart is empty"
          message="Add materials from the shop to check out."
          action={<Button title="Back to shop" variant="secondary" onPress={() => router.back()} />}
        />
      </View>
    );
  }

  return (
    <FormScreen
      topInset={false}
      footer={
        <Button
          title={`Pay ${formatMoney(total)}`}
          icon="lock-closed"
          onPress={pay}
          loading={paying}
          disabled={!canPay}
        />
      }
    >
      {error ? <InlineAlert message={error} /> : null}

      {cart.supplier ? (
        <View style={styles.supplier}>
          <View style={styles.supplierIcon}>
            <Ionicons name="storefront" size={18} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={type.small}>Picked up from</Text>
            <Text style={type.bodyStrong} numberOfLines={1}>
              {cart.supplier.name}
            </Text>
          </View>
        </View>
      ) : null}

      <Text style={styles.section}>Materials</Text>
      <Card style={styles.card}>
        {cart.lines.map((l, i) => (
          <Animated.View
            key={l.product.id}
            layout={LinearTransition}
            entering={FadeIn}
            style={[styles.line, i > 0 && styles.divider]}
          >
            <Text style={styles.lineEmoji}>{l.product.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong} numberOfLines={1}>
                {l.product.name}
              </Text>
              <Text style={type.small}>
                {formatMoney(l.product.price_cents)} / {l.product.unit} · {formatMoney(l.product.price_cents * l.qty)}
              </Text>
            </View>
            <QuantityStepper
              name={l.product.name}
              qty={l.qty}
              onAdd={() => cart.add(l.product)}
              onRemove={() => cart.remove(l.product.id)}
            />
          </Animated.View>
        ))}
      </Card>

      <Text style={styles.section}>Jobsite</Text>
      <TextField
        label="Jobsite address"
        value={address}
        onChangeText={(t) => {
          setAddress(t);
          setCoords(null);
        }}
        placeholder="45 Front St E, Toronto"
        autoComplete="street-address"
        textContentType="fullStreetAddress"
        maxLength={200}
        returnKeyType="done"
      />
      <Pressable
        onPress={useCurrentLocation}
        disabled={locating}
        style={({ pressed }) => [styles.locate, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
      >
        <Ionicons name={coords ? "checkmark-circle" : "locate"} size={18} color={colors.brand} />
        <Text style={styles.locateText}>
          {locating ? "Finding you…" : coords ? "Using your current location" : "Use my current location"}
        </Text>
      </Pressable>
      <TextField
        label="Site notes (optional)"
        value={notes}
        onChangeText={setNotes}
        placeholder="Gate code, where to drop materials, who to call on arrival"
        multiline
        maxLength={300}
        style={styles.notes}
        hint={notes.length > 240 ? `${300 - notes.length} characters left` : "Your driver sees these notes."}
      />

      <Text style={styles.section}>Summary</Text>
      <Card style={styles.card}>
        <Row label="Subtotal" value={formatMoney(cart.subtotalCents)} />
        <Row label="Delivery" value={cart.deliveryFeeCents === 0 ? "Free" : formatMoney(cart.deliveryFeeCents)} />
        {toFreeDelivery > 0 ? (
          <Animated.Text entering={FadeIn} style={styles.freeHint}>
            Add {formatMoney(toFreeDelivery)} more for free delivery
          </Animated.Text>
        ) : null}
        <View style={styles.totalDivider} />
        <Row label="Total" value={formatMoney(total)} strong />
      </Card>
      <View style={styles.eta}>
        <Ionicons name="time-outline" size={18} color={colors.brand} />
        <Text style={styles.etaText}>Estimated delivery {formatDeliverBy(estimateDeliverBy()).replace(/^Today/, "today")}</Text>
      </View>
      <Text style={styles.fineprint}>
        You can cancel for a full refund until the driver picks up your materials.
      </Text>
    </FormScreen>
  );
}

/** Cancels an order whose payment was abandoned. Best effort: unpaid orders also expire after 30 min. */
function abandon(orderId: string) {
  callFunction("cancel-order", { order_id: orderId }).catch(() => {});
}

async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
    const results = await Promise.race([Location.geocodeAsync(address), timeout]);
    const hit = results?.[0];
    return hit ? { lat: hit.latitude, lng: hit.longitude } : null;
  } catch {
    return null;
  }
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={strong ? type.heading : [type.body, { color: colors.textMuted }]}>{label}</Text>
      <Text style={strong ? type.heading : type.bodyStrong}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, backgroundColor: colors.bg, justifyContent: "center" },
  section: { ...type.caption, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: spacing.sm, marginTop: spacing.md },
  card: { marginBottom: spacing.lg, paddingVertical: spacing.sm },
  line: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.md, gap: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  lineEmoji: { fontSize: 26 },
  locate: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: -spacing.sm, marginBottom: spacing.lg, paddingVertical: spacing.sm },
  locateText: { color: colors.brand, fontWeight: "600", fontSize: 14 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 },
  totalDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.sm },
  fineprint: { ...type.small, textAlign: "center", marginBottom: spacing.lg },
  supplier: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.brandSoft,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  supplierIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  notes: { minHeight: 96, textAlignVertical: "top", paddingTop: spacing.md },
  freeHint: { ...type.small, color: colors.brand, fontWeight: "600", marginTop: 2, marginBottom: 4 },
  eta: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: spacing.sm },
  etaText: { ...type.bodyStrong, color: colors.brandDark },
});
