import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import { useSmoothCoordinate } from "../hooks/useSmoothCoordinate";
import { colors, radius } from "../theme";

type Point = { latitude: number; longitude: number };

type Props = {
  driver: Point | null;
  dropoff: Point | null;
  /** Supplier pickup point, shown before the driver has collected the materials. */
  pickup?: Point | null;
  height?: number;
};

const FALLBACK = { latitude: 43.6532, longitude: -79.3832 }; // Toronto

/** Shows the driver (moving smoothly) and the drop-off point, keeping both in view. */
export function DeliveryMap({ driver, dropoff, pickup = null, height = 280 }: Props) {
  const ref = useRef<MapView>(null);
  const smooth = useSmoothCoordinate(driver);
  const fitted = useRef(false);

  useEffect(() => {
    const pts = [driver, pickup, dropoff].filter(Boolean) as Point[];
    if (!pts.length || !ref.current) return;
    if (pts.length === 1) {
      ref.current.animateCamera({ center: pts[0], zoom: 15 }, { duration: 600 });
    } else {
      ref.current.fitToCoordinates(pts, {
        edgePadding: { top: 60, right: 60, bottom: 60, left: 60 },
        animated: fitted.current,
      });
    }
    fitted.current = true;
  }, [driver?.latitude, driver?.longitude, dropoff?.latitude, dropoff?.longitude, pickup?.latitude, pickup?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  const center = driver ?? pickup ?? dropoff ?? FALLBACK;

  return (
    <View style={[styles.wrap, { height }]}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...center, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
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
