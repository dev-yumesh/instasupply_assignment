import type { ExpoConfig } from "expo/config";

const BRAND = "#0E7C66";

const config: ExpoConfig = {
  name: "QuickDrop",
  // The Expo project slug. Set EXPO_SLUG when your Expo project uses a different one.
  slug: process.env.EXPO_SLUG ?? "quickdrop-assignment",
  owner: "devyumesh",
  scheme: "quickdrop",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#F6F7F9",
  ios: {
    bundleIdentifier: "com.quickdrop.buildtest",
    supportsTablet: false,
    infoPlist: {
      UIBackgroundModes: ["location", "remote-notification"],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "com.quickdrop.buildtest",
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    permissions: [
      "ACCESS_COARSE_LOCATION",
      "ACCESS_FINE_LOCATION",
      "ACCESS_BACKGROUND_LOCATION",
      "FOREGROUND_SERVICE",
      "FOREGROUND_SERVICE_LOCATION",
      "POST_NOTIFICATIONS",
    ],
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    // Stripe's iOS SDK resolves through Swift Package Manager, which needs dynamic frameworks.
    ["expo-build-properties", { ios: { useFrameworks: "dynamic" } }],
    "expo-router",
    "expo-secure-store",
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 160, resizeMode: "contain", backgroundColor: "#FFFFFF" },
    ],
    ["@stripe/stripe-react-native", { merchantIdentifier: "", enableGooglePay: false }],
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "QuickDrop shares your location with the customer while you are delivering their order, even when the app is in the background.",
        locationWhenInUsePermission: "QuickDrop uses your location to show deliveries near you and the drop-off point.",
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        motionUsagePermission: false,
      },
    ],
    ["expo-notifications", { color: BRAND, defaultChannel: "deliveries" }],
    ["react-native-maps", { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY ?? "" }],
    "./plugins/with-android-release-fixes",
  ],
  experiments: { typedRoutes: false },
  extra: {
    // Expo project id is public (it appears in every push token request).
    eas: { projectId: process.env.EAS_PROJECT_ID ?? "fca2ba79-3d2c-4d6d-a697-dc38a1d5b8f9" },
  },
};

export default config;
