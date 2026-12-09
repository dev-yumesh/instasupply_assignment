import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView as RNScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type RefreshControlProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useNavigation, usePreventRemove } from "expo-router";
import { GestureDetector, ScrollView, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  interpolate,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadowStrong, spacing, type } from "../theme";

const MAP_HEIGHT = 280;
/** How far (after resistance) the map has to be pulled before releasing expands it. */
const PULL_TO_EXPAND = 70;
const RESISTANCE = 0.55;
const H_PAD = spacing.xl;
const TIMING = { duration: 320, easing: Easing.out(Easing.cubic) };

type Props = {
  /** Show the map (e.g. only while the order is on the way). */
  enabled: boolean;
  /** Renders the map. `expanded` changes after each resize so the map can re-frame its pins. */
  renderMap: (expanded: boolean) => ReactNode;
  /** Under the map while collapsed (e.g. "Live · updated 14:05"). */
  caption?: ReactNode;
  /** Card pinned to the bottom of the full-screen map. */
  expandedFooter?: ReactNode;
  /** Content above the map (alerts). */
  header?: ReactNode;
  /** Content below the map. */
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Used only while the map is hidden: pulling down is reserved for the map otherwise. */
  refreshControl?: React.ReactElement<RefreshControlProps>;
};

/**
 * A scroll screen with a live map near the top. Pulling down at the top (or tapping the map)
 * grows the same map to fill the screen; the close button, Android back and iOS swipe-back
 * shrink it again. The map is one view that never remounts, so tiles and camera are kept.
 */
export function ExpandableMapScroll({
  enabled,
  renderMap,
  caption,
  expandedFooter,
  header,
  children,
  contentContainerStyle,
  refreshControl,
}: Props) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const scrollRef = useAnimatedRef<RNScrollView>();
  const scrollY = useScrollOffset(scrollRef);
  const slotY = useSharedValue(-1); // map position inside the scroll content; -1 until measured
  const containerH = useSharedValue(0);
  const progress = useSharedValue(0); // 0 collapsed → 1 full screen
  const pull = useSharedValue(0);
  const startedAtTop = useSharedValue(false);
  const [expanded, setExpanded] = useState(false);

  const expand = useCallback(() => {
    if (!enabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setExpanded(true);
    progress.value = withTiming(1, TIMING);
    pull.value = withTiming(0, TIMING);
  }, [enabled, progress, pull]);

  const collapse = useCallback(() => {
    setExpanded(false);
    progress.value = withTiming(0, TIMING);
  }, [progress]);

  // The map goes away (e.g. delivered) while it is full screen.
  useEffect(() => {
    if (!enabled && expanded) collapse();
  }, [enabled, expanded, collapse]);

  // Back button, header back and swipe-back close the full-screen map before leaving.
  usePreventRemove(expanded, collapse);
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !expanded });
  }, [navigation, expanded]);

  // Pull down from the top of the list. Runs next to the scroll view's own gesture; it only
  // counts when the list was already at the top when the finger went down.
  const pullGesture = usePanGesture({
    enabled: enabled && !expanded,
    runOnJS: true,
    activeOffsetY: 12,
    failOffsetY: -12,
    failOffsetX: [-24, 24],
    onBegin: () => {
      startedAtTop.value = scrollY.value <= 2;
    },
    onUpdate: (e) => {
      if (startedAtTop.value) pull.value = Math.max(0, e.translationY) * RESISTANCE;
    },
    onDeactivate: () => {
      if (startedAtTop.value && pull.value >= PULL_TO_EXPAND) expand();
      else pull.value = withSpring(0, { damping: 18, stiffness: 220 });
    },
    onFinalize: () => {
      startedAtTop.value = false;
    },
  });

  const mapStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const collapsedTop = slotY.value - scrollY.value;
    return {
      opacity: slotY.value < 0 ? 0 : 1,
      top: interpolate(p, [0, 1], [collapsedTop, 0]),
      left: interpolate(p, [0, 1], [H_PAD, 0]),
      right: interpolate(p, [0, 1], [H_PAD, 0]),
      height: interpolate(p, [0, 1], [MAP_HEIGHT + pull.value, containerH.value]),
      borderRadius: interpolate(p, [0, 1], [radius.lg, 0]),
    };
  });

  const expandedChrome = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.5, 1], [0, 1], "clamp"),
  }));
  const collapsedChrome = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4], [1, 0], "clamp"),
  }));
  const pullHint = useAnimatedStyle(() => ({
    opacity: interpolate(pull.value, [PULL_TO_EXPAND * 0.4, PULL_TO_EXPAND], [0, 1], "clamp"),
  }));

  return (
    <View
      style={styles.root}
      onLayout={(e: LayoutChangeEvent) => {
        containerH.value = e.nativeEvent.layout.height;
      }}
    >
      <GestureDetector gesture={pullGesture}>
        <View
          style={styles.root}
          accessibilityElementsHidden={expanded}
          importantForAccessibility={expanded ? "no-hide-descendants" : "auto"}
        >
          <ScrollView
            ref={scrollRef}
            simultaneousWith={pullGesture}
            contentContainerStyle={contentContainerStyle}
            // While the map is shown, pulling down belongs to the map (no rubber band, no refresh).
            bounces={!enabled}
            overScrollMode={enabled ? "never" : "auto"}
            refreshControl={enabled ? undefined : refreshControl}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
          >
            {header}
            {enabled ? (
              <View
                style={styles.slot}
                onLayout={(e) => {
                  // y inside the scroll content, so the overlay can follow the scroll
                  slotY.value = e.nativeEvent.layout.y;
                }}
              >
                <Pressable
                  onPress={expand}
                  style={styles.mapSpace}
                  accessibilityRole="button"
                  accessibilityLabel="Live map"
                  accessibilityHint="Opens the map full screen"
                />
                {caption}
              </View>
            ) : null}
            {children}
          </ScrollView>
        </View>
      </GestureDetector>

      {enabled ? (
        <Animated.View
          style={[styles.map, mapStyle]}
          // Collapsed, touches go through to the list (scroll, pull, tap to expand).
          pointerEvents={expanded ? "auto" : "none"}
        >
          {renderMap(expanded)}

          <Animated.View style={[styles.expandBadge, collapsedChrome]}>
            <Ionicons name="expand" size={16} color={colors.text} />
          </Animated.View>
          <Animated.View style={[styles.pullHint, pullHint]}>
            <Text style={styles.pullHintText}>Release to open the map</Text>
          </Animated.View>

          {expanded ? (
            <>
              <Animated.View style={[styles.closeWrap, expandedChrome]}>
                <Pressable
                  onPress={collapse}
                  hitSlop={10}
                  style={({ pressed }) => [styles.close, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Close full-screen map"
                >
                  <Ionicons name="close" size={22} color={colors.text} />
                </Pressable>
              </Animated.View>
              {expandedFooter ? (
                <Animated.View
                  style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }, expandedChrome]}
                >
                  {expandedFooter}
                </Animated.View>
              ) : null}
            </>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  slot: { marginBottom: spacing.lg },
  mapSpace: { height: MAP_HEIGHT, borderRadius: radius.lg },
  map: { position: "absolute", overflow: "hidden", backgroundColor: colors.border },
  expandBadge: {
    position: "absolute",
    top: spacing.md,
    right: spacing.md,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...shadowStrong,
  },
  pullHint: {
    position: "absolute",
    bottom: spacing.md,
    alignSelf: "center",
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  pullHintText: { ...type.caption, color: "#FFFFFF", fontWeight: "600" },
  closeWrap: { position: "absolute", top: spacing.md, right: spacing.md },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...shadowStrong,
  },
  footer: { position: "absolute", left: spacing.md, right: spacing.md, bottom: 0 },
});
