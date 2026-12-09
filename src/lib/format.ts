import { colors } from "../theme";
import type { DeliveryStatus, OrderStatus, PaymentStatus } from "./types";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

export const formatMoney = (cents: number) => money.format(cents / 100);

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today, ${time}`;
  return `${d.toLocaleDateString("en-CA", { month: "short", day: "numeric" })}, ${time}`;
}

export function formatTime(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
}

/** "Today by 2:45 p.m." or "Dec 10 by 9:00 a.m." */
export function formatDeliverBy(iso: string | Date): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return `${sameDay ? "Today" : d.toLocaleDateString("en-CA", { month: "short", day: "numeric" })} by ${formatTime(d)}`;
}

export const shortId = (id: string) => `#${id.slice(0, 6).toUpperCase()}`;

type Tone = { label: string; fg: string; bg: string };

export function orderStatusTone(status: OrderStatus, payment?: PaymentStatus | null): Tone {
  switch (status) {
    case "pending_payment":
      return { label: "Awaiting payment", fg: colors.warning, bg: colors.warningSoft };
    case "paid":
      return { label: "Preparing", fg: colors.info, bg: colors.infoSoft };
    case "picked_up":
      return { label: "On the way", fg: colors.brand, bg: colors.brandSoft };
    case "delivered":
      return { label: "Delivered", fg: colors.success, bg: colors.successSoft };
    case "cancelled":
      if (payment === "refunded") return { label: "Refunded", fg: colors.textMuted, bg: colors.border };
      if (payment === "refund_pending") return { label: "Refund pending", fg: colors.warning, bg: colors.warningSoft };
      return { label: "Cancelled", fg: colors.textMuted, bg: colors.border };
    case "expired":
      return { label: "Expired", fg: colors.textMuted, bg: colors.border };
  }
}

export function deliveryStatusTone(status: DeliveryStatus): Tone {
  switch (status) {
    case "unassigned":
      return { label: "Finding driver", fg: colors.warning, bg: colors.warningSoft };
    case "assigned":
      return { label: "Ready for pickup", fg: colors.info, bg: colors.infoSoft };
    case "picked_up":
      return { label: "On the way", fg: colors.brand, bg: colors.brandSoft };
    case "delivered":
      return { label: "Delivered", fg: colors.success, bg: colors.successSoft };
    case "cancelled":
      return { label: "Cancelled", fg: colors.danger, bg: colors.dangerSoft };
  }
}

export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const m = phone.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : phone;
}
