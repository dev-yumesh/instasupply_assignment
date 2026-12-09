import { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, type EdgePadding } from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import { useSmoothCoordinate } from "../hooks/useSmoothCoordinate";
import { colors, radius } from "../theme";

type Point = { latitude: number; longitude: number };

type Props = {
  driver: Point | null;
  dropoff: Point | null;
  /** Supplier pickup point, shown before the driver has collected the materials. */
  pickup?: Point | null;
  /** Fixed height for an inline map. Ignored when `fill` is set. */
  height?: number;
  /** Fill the parent (which owns size and corner radius) instead of using `height`. */
  fill?: boolean;
  /** Change this to re-frame the pins, for example after the map was resized. */
  fitKey?: unknown;
  /** Space kept clear around the pins, e.g. for buttons drawn over the map. */
  edgePadding?: EdgePadding;
};

const FALLBACK = { latitude: 43.6532, longitude: -79.3832 }; // Toronto
const DEFAULT_PADDING: EdgePadding = { top: 60, right: 60, bottom: 60, left: 60 };

/** Shows the driver (moving smoothly) and the drop-off point, keeping both in view. */
export function DeliveryMap({
  driver,
  dropoff,
  pickup = null,
  height = 280,
  fill = false,
  fitKey,
  edgePadding = DEFAULT_PADDING,
}: Props) {
  const ref = useRef<MapView>(null);
  const smooth = useSmoothCoordinate(driver);
  const ready = useRef(false);
  const fitted = useRef(false);
  const latest = useRef({ points: [] as Point[], edgePadding });
  latest.current = { points: [driver, pickup, dropoff].filter(Boolean) as Point[], edgePadding };

  const fit = useCallback(() => {
    // Before the map has laid out, camera calls are dropped (notably on Android); onMapReady retries.
    if (!ready.current || !ref.current) return;
    const { points, edgePadding: padding } = latest.current;
    if (!points.length) return;
    if (points.length === 1) {
      ref.current.animateCamera({ center: points[0], zoom: 15 }, { duration: fitted.current ? 600 : 0 });
    } else {
      ref.current.fitToCoordinates(points, { edgePadding: padding, animated: fitted.current });
    }
    fitted.current = true;
  }, []);

  useEffect(fit, [
    fit,
    driver?.latitude,
    driver?.longitude,
    dropoff?.latitude,
    dropoff?.longitude,
    pickup?.latitude,
    pickup?.longitude,
  ]);

  // Re-frame after a resize, once the new size has been applied.
  useEffect(() => {
    if (fitKey === undefined) return;
    const t = setTimeout(fit, 350);
    return () => clearTimeout(t);
  }, [fitKey, fit]);

  const center = driver ?? pickup ?? dropoff ?? FALLBACK;

  return (
    <View style={fill ? styles.fill : [styles.wrap, { height }]}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...center, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
        onMapReady={() => {
          ready.current = true;
          fit();
        }}
        showsCompass={false}
        toolbarEnabled={false}
        showsPointsOfInterests={false}
        loadingEnabled
        loadingIndicatorColor={colors.brand}
      >
        {pickup ? (
          <Marker coordinate={pickup} title="Pickup" tracksViewChanges={false}>
            <View style={[styles.dropoff, styles.pickup]}>
              <Ionicons name="storefront" size={15} color="#FFFFFF" />
            </View>
          </Marker>
        ) : null}
        {dropoff ? (
          <Marker coordinate={dropoff} title="Jobsite" tracksViewChanges={false}>
            <View style={styles.dropoff}>
              <Ionicons name="construct" size={15} color="#FFFFFF" />
            </View>
          </Marker>
        ) : null}
        {smooth ? (
          <Marker coordinate={smooth} title="Driver" anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={styles.driverHalo}>
              <View style={styles.driver}>
                <Ionicons name="car" size={16} color="#FFFFFF" />
              </View>
            </View>
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.border },
  fill: { flex: 1, backgroundColor: colors.border },
  dropoff: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFFFFF",
  },
  pickup: { backgroundColor: colors.info },
  driverHalo: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(14,124,102,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  driver: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFFFFF",
  },
});
