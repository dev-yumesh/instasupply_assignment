import { useCallback, useMemo, useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useCart } from "../../../src/providers/CartProvider";
import { useLiveQuery } from "../../../src/hooks/useLiveQuery";
import { fetchProducts } from "../../../src/hooks/queries";
import { formatMoney } from "../../../src/lib/format";
import { DELIVERY_FEE_CENTS, FREE_DELIVERY_FROM_CENTS } from "../../../src/lib/pricing";
import { QuantityStepper } from "../../../src/components/QuantityStepper";
import { SkeletonList } from "../../../src/components/ui/Skeleton";
import { EmptyState } from "../../../src/components/ui/EmptyState";
import { Button } from "../../../src/components/ui/Button";
import { colors, radius, shadow, shadowStrong, spacing, type } from "../../../src/theme";
import type { Product } from "../../../src/lib/types";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function Shop() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useAuth();
  const cart = useCart();
  const { data, loading, error, reload } = useLiveQuery("products", fetchProducts, [{ table: "products" }]);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set((data ?? []).map((p) => p.category))], [data]);
  const visible = useMemo(
    () => (category ? (data ?? []).filter((p) => p.category === category) : data ?? []),
    [data, category],
  );

  function addToCart(product: Product) {
    if (!cart.conflictsWith(product)) return cart.add(product);
    Alert.alert(
      "Start a new cart?",
      `Your cart has materials from ${cart.supplier?.name ?? "another supplier"}. Each order comes from one supplier so everything arrives in one trip.`,
      [
        { text: "Keep my cart", style: "cancel" },
        { text: "Start new cart", style: "destructive", onPress: () => cart.replaceWith(product) },
      ],
    );
  }

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const firstName = profile?.full_name?.split(" ")[0];

  const renderItem = ({ item, index }: { item: Product; index: number }) => (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 40).duration(300)} style={styles.card}>
      <View style={styles.emoji}>
        <Text style={styles.emojiText}>{item.emoji}</Text>
      </View>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatMoney(item.price_cents)} / {item.unit}
        </Text>
        {item.supplier ? (
          <View style={styles.supplierRow}>
            <Ionicons name="storefront-outline" size={12} color={colors.textSubtle} />
            <Text style={styles.supplier} numberOfLines={1}>
              {item.supplier.name}
            </Text>
          </View>
        ) : null}
      </View>
      <QuantityStepper
        name={item.name}
        qty={cart.qtyOf(item.id)}
        onAdd={() => addToCart(item)}
        onRemove={() => cart.remove(item.id)}
      />
    </Animated.View>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={visible}
        keyExtractor={(p) => p.id}
        renderItem={renderItem}
        contentContainerStyle={[
          styles.list,
          { paddingTop: insets.top + spacing.lg, paddingBottom: cart.count ? 120 : spacing.xxl },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.greeting}>
              {greeting()}
              {firstName ? `, ${firstName}` : ""}
            </Text>
            <Text style={styles.title}>Building supplies, delivered to your jobsite</Text>
            <View style={styles.promise}>
              <Ionicons name="flash-outline" size={16} color={colors.brand} />
              <Text style={styles.promiseText}>
                Same-day delivery · Free over {formatMoney(FREE_DELIVERY_FROM_CENTS).replace(".00", "")}, otherwise{" "}
                {formatMoney(DELIVERY_FEE_CENTS)}
              </Text>
            </View>
            {categories.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
                style={styles.chipsScroll}
              >
                {[null, ...categories].map((c) => {
                  const active = c === category;
                  return (
                    <Pressable
                      key={c ?? "all"}
                      onPress={() => setCategory(c)}
                      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && { opacity: 0.7 }]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{c ?? "All"}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonList count={6} height={88} />
          ) : (
            <EmptyState
              icon="storefront-outline"
              title={error ? "Couldn't load materials" : "Nothing in stock right now"}
              message={error ? "Check your connection and try again." : "Please check back soon."}
              action={error ? <Button title="Try again" variant="secondary" onPress={reload} /> : undefined}
            />
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        showsVerticalScrollIndicator={false}
      />

      {cart.count > 0 ? (
        <Animated.View
          entering={SlideInDown.springify().damping(18)}
          exiting={SlideOutDown.duration(200)}
          style={styles.cartWrap}
        >
          <Pressable
            onPress={() => router.push("/checkout")}
            style={({ pressed }) => [styles.cartBar, pressed && { transform: [{ scale: 0.98 }] }]}
            accessibilityRole="button"
            accessibilityLabel={`View cart, ${cart.count} items, ${formatMoney(cart.subtotalCents)}`}
          >
            <View style={styles.cartCount}>
              <Text style={styles.cartCountText}>{cart.count}</Text>
            </View>
            <Text style={styles.cartLabel}>View cart</Text>
            <Text style={styles.cartTotal}>{formatMoney(cart.subtotalCents)}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  list: { paddingHorizontal: spacing.xl },
  header: { marginBottom: spacing.lg },
  greeting: { ...type.caption, fontSize: 14 },
  title: { ...type.title, fontSize: 24, lineHeight: 30, marginTop: 2 },
  promise: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brandSoft,
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    marginTop: spacing.md,
  },
  promiseText: { color: colors.brandDark, fontSize: 13, fontWeight: "600", flexShrink: 1 },
  chipsScroll: { marginTop: spacing.lg, marginHorizontal: -spacing.xl },
  chips: { paddingHorizontal: spacing.xl, gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    height: 36,
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { fontSize: 14, fontWeight: "600", color: colors.text },
  chipTextActive: { color: "#FFFFFF" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow,
  },
  emoji: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  emojiText: { fontSize: 32 },
  info: { flex: 1, marginRight: spacing.sm },
  name: { ...type.bodyStrong },
  meta: { ...type.bodyStrong, marginTop: 4 },
  supplierRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  supplier: { ...type.small, flexShrink: 1 },
  cartWrap: { position: "absolute", left: spacing.lg, right: spacing.lg, bottom: spacing.md },
  cartBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brand,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    height: 58,
    ...shadowStrong,
  },
  cartCount: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  cartCountText: { color: "#FFFFFF", fontWeight: "800" },
  cartLabel: { flex: 1, color: "#FFFFFF", fontWeight: "700", fontSize: 16, marginLeft: spacing.md },
  cartTotal: { color: "#FFFFFF", fontWeight: "800", fontSize: 16 },
});
