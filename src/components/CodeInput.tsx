import { forwardRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import Animated, { useAnimatedStyle, withTiming, ZoomIn } from "react-native-reanimated";
import { colors, radius, spacing } from "../theme";

const LENGTH = 6;

type Props = {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  error?: boolean;
  disabled?: boolean;
};

/** Six boxes backed by one hidden input, so paste and SMS autofill work on both platforms. */
export const CodeInput = forwardRef<TextInputInstance, Props>(function CodeInput(
  { value, onChange, onComplete, error, disabled },
  ref,
) {
  const [focused, setFocused] = useState(false);
  let inputRef: TextInputInstance | null = null;

  return (
    <Pressable
      onPress={() => inputRef?.focus()}
      accessibilityRole="none"
      accessibilityLabel="Verification code"
      style={styles.row}
    >
      {Array.from({ length: LENGTH }, (_, i) => (
        <Box key={i} char={value[i]} active={focused && i === Math.min(value.length, LENGTH - 1)} error={!!error} />
      ))}
      <TextInput
        ref={(r) => {
          inputRef = r;
          if (typeof ref === "function") ref(r);
          else if (ref) ref.current = r;
        }}
        value={value}
        onChangeText={(t) => {
          const digits = t.replace(/\D/g, "").slice(0, LENGTH);
          onChange(digits);
          if (digits.length === LENGTH) onComplete?.(digits);
        }}
        editable={!disabled}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={LENGTH}
        autoFocus
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.hidden}
        caretHidden
        importantForAutofill="yes"
        accessibilityLabel="Verification code"
      />
    </Pressable>
  );
});

function Box({ char, active, error }: { char?: string; active: boolean; error: boolean }) {
  const frame = useAnimatedStyle(() => ({
    borderColor: withTiming(error ? colors.danger : active ? colors.brand : colors.border, { duration: 150 }),
    transform: [{ scale: withTiming(active ? 1.04 : 1, { duration: 150 }) }],
  }));
  return (
    <Animated.View style={[styles.box, frame]}>
      {char ? (
        <Animated.Text entering={ZoomIn.duration(140)} style={styles.char}>
          {char}
        </Animated.Text>
      ) : (
        <Text style={styles.char}> </Text>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  box: {
    flex: 1,
    aspectRatio: 0.86,
    maxHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  char: { fontSize: 24, fontWeight: "700", color: colors.text },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
