import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../providers/AuthProvider";
import { formatPhone } from "../lib/format";
import { Card } from "./ui/Card";
import { Button } from "./ui/Button";
import { colors, spacing, type } from "../theme";

export function AccountScreen({ topInset = true }: { topInset?: boolean }) {
  const insets = useSafeAreaInsets();
  const { profile, session, signOut } = useAuth();
  const initials = (profile?.full_name || session?.user.email || "?")
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  function confirmSignOut() {
    Alert.alert("Sign out?", "You'll need your password and a phone code to sign back in.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: signOut },
    ]);
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: (topInset ? insets.top : 0) + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
      ]}
    >
      {topInset ? <Text style={styles.title}>Account</Text> : null}
      <Animated.View entering={FadeInDown.duration(300)}>
        <Card style={styles.profile}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={type.heading}>{profile?.full_name || "InstaSupply member"}</Text>
            <Text style={type.caption}>{profile?.role === "driver" ? "Driver" : "Customer"}</Text>
          </View>
        </Card>

        <Card style={styles.details}>
          <Detail icon="mail-outline" label="Email" value={session?.user.email ?? ""} />
          <Detail icon="call-outline" label="Phone" value={formatPhone(profile?.phone)} />
          <Detail icon="shield-checkmark-outline" label="Security" value="Password + SMS code" last />
        </Card>

        <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={confirmSignOut} />
      </Animated.View>
    </ScrollView>
  );
}

function Detail({
  icon,
  label,
  value,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detail, !last && styles.detailBorder]}>
      <Ionicons name={icon} size={20} color={colors.textMuted} />
      <View style={{ flex: 1 }}>
        <Text style={type.small}>{label}</Text>
        <Text style={type.body} numberOfLines={1}>
          {value || "—"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.xl },
  title: { ...type.title, fontSize: 26, marginBottom: spacing.xl },
  profile: { flexDirection: "row", alignItems: "center", gap: spacing.lg, marginBottom: spacing.lg },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.brand, fontWeight: "800", fontSize: 20 },
  details: { marginBottom: spacing.xl, paddingVertical: spacing.xs },
  detail: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  detailBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
