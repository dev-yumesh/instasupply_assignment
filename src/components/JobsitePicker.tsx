import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, type MapPressEvent, type MarkerDragStartEndEvent } from "react-native-maps";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { addressFor, geocodeAddress } from "../lib/geocoding";
import { TextField } from "./ui/TextField";
import { colors, radius, spacing, type } from "../theme";

export type Pin = { latitude: number; longitude: number };

/** Where the pin came from. A pin the customer placed is never moved by typing. */
type Source = "address" | "gps" | "map";

type Lookup = "idle" | "searching" | "found" | "not_found" | "failed";

type Props = {
  address: string;
  onAddressChange: (text: string) => void;
  pin: Pin | null;
  onPinChange: (pin: Pin | null) => void;
  /** Shown when the pin is too far from the supplier. */
  outsideAreaMessage?: string | null;
  /** Where to center the map before there is a pin (the supplier). */
  fallbackCenter?: Pin | null;
};

const TORONTO: Pin = { latitude: 43.6532, longitude: -79.3832 };
const LOOKUP_DELAY_MS = 900;
const MIN_LOOKUP_LENGTH = 6;

/**
 * Jobsite address plus a map pin the customer confirms. Typing looks the address up on the
 * phone's own geocoder (no API key); the pin can then be moved by tapping the map.
 * The typed text stays as the label the driver reads (unit, gate, lot number).
 */
export function JobsitePicker({ address, onAddressChange, pin, onPinChange, outsideAreaMessage, fallbackCenter }: Props) {
  const map = useRef<MapView>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef(0);
  const [source, setSource] = useState<Source | null>(null);
  const [lookup, setLookup] = useState<Lookup>("idle");
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  /** The customer placed the pin, then edited the text: offer to move the pin to the new text. */
  const [textChangedSincePin, setTextChangedSincePin] = useState(false);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Keep the pin in view whenever it moves.
  useEffect(() => {
    if (!pin) return;
    map.current?.animateCamera({ center: pin, zoom: 16 }, { duration: 450 });
  }, [pin?.latitude, pin?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  async function lookUp(text: string) {
    const id = ++request.current;
    setLookup("searching");
    try {
      const hit = await geocodeAddress(text);
      if (id !== request.current) return; // a newer search started
      if (hit) {
        onPinChange(hit);
        setSource("address");
        setTextChangedSincePin(false);
        setLookup("found");
      } else {
        setLookup("not_found");
      }
    } catch {
      if (id === request.current) setLookup("failed");
    }
  }

  function onChangeText(text: string) {
    onAddressChange(text);
    setLocateError(null);
    if (timer.current) clearTimeout(timer.current);

    // A pin the customer placed by hand or by GPS stays put; the text is just its label.
    if (pin && (source === "map" || source === "gps")) {
      setTextChangedSincePin(true);
      return;
    }

    onPinChange(null);
    request.current++; // drop any lookup still in flight
    if (text.trim().length < MIN_LOOKUP_LENGTH) {
      setLookup("idle");
      return;
    }
    setLookup("searching");
    timer.current = setTimeout(() => lookUp(text.trim()), LOOKUP_DELAY_MS);
  }

  function placeByHand(point: Pin) {
    request.current++;
    if (timer.current) clearTimeout(timer.current);
    onPinChange(point);
    setSource("map");
    setTextChangedSincePin(false);
    setLookup("found");
  }

  async function useCurrentLocation() {
    setLocating(true);
    setLocateError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setLocateError("Location access is off. Type the address, or tap the map to place the pin.");
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const point = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      request.current++;
      if (timer.current) clearTimeout(timer.current);
      onPinChange(point);
      setSource("gps");
      setTextChangedSincePin(false);
      setLookup("found");
      const line = await addressFor(point);
      if (line) onAddressChange(line);
    } catch {
      setLocateError("We couldn't get your location. Type the address, or tap the map to place the pin.");
    } finally {
      setLocating(false);
    }
  }

  const showMap = !!pin || lookup === "not_found" || lookup === "failed";
  const center = pin ?? fallbackCenter ?? TORONTO;

  return (
    <View>
      <TextField
        label="Jobsite address"
        value={address}
        onChangeText={onChangeText}
        placeholder="45 Front St E, Toronto"
        autoComplete="street-address"
        textContentType="fullStreetAddress"
        maxLength={200}
        returnKeyType="done"
        hint="Add a unit or lot number if the driver needs one."
      />

      <Pressable
        onPress={useCurrentLocation}
        disabled={locating}
        style={({ pressed }) => [styles.locate, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
      >
        {locating ? (
          <ActivityIndicator size="small" color={colors.brand} />
        ) : (
          <Ionicons name={source === "gps" ? "checkmark-circle" : "locate"} size={18} color={colors.brand} />
        )}
        <Text style={styles.locateText}>
          {locating ? "Finding you…" : source === "gps" ? "Using your current location" : "Use my current location"}
        </Text>
      </Pressable>

      {showMap ? (
        <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(150)} layout={LinearTransition} style={styles.mapWrap}>
          <MapView
            ref={map}
            style={StyleSheet.absoluteFill}
            initialRegion={{ ...center, latitudeDelta: pin ? 0.01 : 0.25, longitudeDelta: pin ? 0.01 : 0.25 }}
            // The form scrolls; the map only takes taps and pinch-zoom so it never fights the scroll.
            scrollEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            toolbarEnabled={false}
            showsPointsOfInterests={false}
            onPress={(e: MapPressEvent) => placeByHand(e.nativeEvent.coordinate)}
            accessibilityLabel="Jobsite map. Tap to place the pin."
          >
            {pin ? (
              <Marker
                coordinate={pin}
                draggable
                onDragEnd={(e: MarkerDragStartEndEvent) => placeByHand(e.nativeEvent.coordinate)}
                tracksViewChanges={false}
              >
                <View style={styles.pin}>
                  <Ionicons name="construct" size={15} color="#FFFFFF" />
                </View>
              </Marker>
            ) : null}
          </MapView>
        </Animated.View>
      ) : null}

      <Status
        lookup={lookup}
        hasPin={!!pin}
        locateError={locateError}
        outsideAreaMessage={outsideAreaMessage ?? null}
      />

      {textChangedSincePin && address.trim().length >= MIN_LOOKUP_LENGTH ? (
        <Pressable
          onPress={() => {
            setTextChangedSincePin(false);
            lookUp(address.trim());
          }}
          hitSlop={8}
          style={styles.relocate}
          accessibilityRole="button"
        >
          <Ionicons name="pin-outline" size={16} color={colors.brand} />
          <Text style={styles.locateText}>Move the pin to this address</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Status({
  lookup,
  hasPin,
  locateError,
  outsideAreaMessage,
}: {
  lookup: Lookup;
  hasPin: boolean;
  locateError: string | null;
  outsideAreaMessage: string | null;
}) {
  let icon: keyof typeof Ionicons.glyphMap | null = null;
  let tint: string = colors.textMuted;
  let text: string | null = null;

  if (locateError) {
    [icon, tint, text] = ["warning-outline", colors.warning, locateError];
  } else if (lookup === "searching") {
    text = "Finding the address on the map…";
  } else if (hasPin && outsideAreaMessage) {
    [icon, tint, text] = ["alert-circle", colors.danger, outsideAreaMessage];
  } else if (hasPin) {
    [icon, tint, text] = ["checkmark-circle", colors.success, "Is the pin on the right spot? Tap the map to move it."];
  } else if (lookup === "not_found") {
    [icon, tint, text] = ["warning-outline", colors.warning, "We couldn't find that address. Check it, or tap the map to place the pin."];
  } else if (lookup === "failed") {
    [icon, tint, text] = ["cloud-offline-outline", colors.warning, "We couldn't look up the address. Tap the map to place the pin."];
  }

  if (!text) return null;
  return (
    <Animated.View key={text} entering={FadeIn.duration(180)} style={styles.status} accessibilityLiveRegion="polite">
      {lookup === "searching" && !locateError ? (
        <ActivityIndicator size="small" color={colors.textMuted} />
      ) : icon ? (
        <Ionicons name={icon} size={16} color={tint} />
      ) : null}
      <Text style={[styles.statusText, { color: tint }]}>{text}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  locate: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: -spacing.sm, paddingVertical: spacing.sm, alignSelf: "flex-start" },
  locateText: { color: colors.brand, fontWeight: "600", fontSize: 14 },
  mapWrap: {
    height: 200,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.border,
    marginTop: spacing.sm,
  },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFFFFF",
  },
  status: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: spacing.sm },
  statusText: { ...type.caption, flex: 1, lineHeight: 18 },
  relocate: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm, alignSelf: "flex-start" },
});
