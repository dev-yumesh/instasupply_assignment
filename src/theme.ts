import { Platform } from "react-native";

export const colors = {
  brand: "#0E7C66",
  brandDark: "#0A5E4D",
  brandSoft: "#E3F4EF",
  bg: "#F6F7F9",
  surface: "#FFFFFF",
  text: "#0F172A",
  textMuted: "#64748B",
  textSubtle: "#94A3B8",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  danger: "#DC2626",
  dangerSoft: "#FEE2E2",
  warning: "#B45309",
  warningSoft: "#FEF3C7",
  info: "#1D4ED8",
  infoSoft: "#DBEAFE",
  success: "#15803D",
  successSoft: "#DCFCE7",
  overlay: "rgba(15, 23, 42, 0.45)",
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

export const type = {
  display: { fontSize: 30, fontWeight: "800" as const, letterSpacing: -0.6, color: colors.text },
  title: { fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.3, color: colors.text },
  heading: { fontSize: 17, fontWeight: "700" as const, color: colors.text },
  body: { fontSize: 15, fontWeight: "400" as const, color: colors.text, lineHeight: 21 },
  bodyStrong: { fontSize: 15, fontWeight: "600" as const, color: colors.text },
  caption: { fontSize: 13, fontWeight: "500" as const, color: colors.textMuted },
  small: { fontSize: 12, fontWeight: "500" as const, color: colors.textMuted },
};

export const shadow = Platform.select({
  ios: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  default: { elevation: 2 },
});

export const shadowStrong = Platform.select({
  ios: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  default: { elevation: 8 },
});
