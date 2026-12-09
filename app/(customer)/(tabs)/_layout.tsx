import { Tabs } from "expo-router";
import { tabIcon } from "../../../src/components/TabBarIcon";
import { colors } from "../../../src/theme";

export default function CustomerTabs() {
  // The tab bar pads itself for the gesture area / 3-button navigation bar.
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: "shift",
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textSubtle,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="shop" options={{ title: "Shop", tabBarIcon: tabIcon("storefront-outline", "storefront") }} />
      <Tabs.Screen name="orders" options={{ title: "Orders", tabBarIcon: tabIcon("receipt-outline", "receipt") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: tabIcon("person-outline", "person") }} />
    </Tabs>
  );
}
