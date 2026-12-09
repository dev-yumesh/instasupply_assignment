import * as Location from "expo-location";

/**
 * Android: a foreground service with a persistent notification keeps location updates
 * running when the app is in the background or swiped away (required on Android 10+).
 */
export const backgroundLocationOptions: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.High,
  timeInterval: 5000,
  distanceInterval: 10,
  deferredUpdatesInterval: 5000,
  foregroundService: {
    notificationTitle: "Delivery in progress",
    notificationBody: "Sharing your location with the customer until you mark it delivered.",
    notificationColor: "#0E7C66",
    killServiceOnDestroy: false,
  },
};
