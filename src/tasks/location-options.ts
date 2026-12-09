// Resolved to location-options.ios.ts / location-options.android.ts by Metro.
// This file only exists for TypeScript and other platforms.
import * as Location from "expo-location";

export const backgroundLocationOptions: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.High,
  timeInterval: 5000,
  distanceInterval: 10,
};
