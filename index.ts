// Background tasks must be registered before the app renders, including when Android
// starts the JS runtime headless for a location update.
import "./src/tasks/location-task";
import "expo-router/entry";
