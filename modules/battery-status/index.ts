import { NativeModule, requireOptionalNativeModule } from "expo";

export type BatteryStatus = {
  /** 0–1, or -1 when the device can't report it (e.g. iOS Simulator). */
  level: number;
  isLowPowerMode: boolean;
  isCharging: boolean;
};

type Events = {
  onChange(status: BatteryStatus): void;
};

declare class BatteryStatusModule extends NativeModule<Events> {
  getStatusAsync(): Promise<BatteryStatus>;
}

/**
 * Null when the native code isn't in the binary (e.g. Expo Go). Callers treat that as
 * "battery unknown" instead of crashing.
 */
const native = requireOptionalNativeModule<BatteryStatusModule>("BatteryStatus");

export const isAvailable = native != null;

export function getStatusAsync(): Promise<BatteryStatus | null> {
  return native ? native.getStatusAsync() : Promise.resolve(null);
}

export function addChangeListener(listener: (status: BatteryStatus) => void): { remove(): void } {
  if (!native) return { remove() {} };
  return native.addListener("onChange", listener);
}
