import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { callFunction, ApiError, errorMessage } from "../../src/lib/api";
import { normalisePhone } from "../../src/lib/phone";
import { useAuth } from "../../src/providers/AuthProvider";
import { FormScreen } from "../../src/components/ui/Screen";
import { Button } from "../../src/components/ui/Button";
import { TextField } from "../../src/components/ui/TextField";
import { InlineAlert } from "../../src/components/ui/InlineAlert";
import { CodeInput } from "../../src/components/CodeInput";
import { AuthHeader } from "../../src/components/Brand";
import { colors, spacing, type } from "../../src/theme";

const RESEND_SECONDS = 30;

/** The server rejected the session; AuthProvider is already signing out. */
const isSessionGone = (e: unknown) => e instanceof ApiError && e.status === 401;

export default function Verify() {
  const { markVerified, refreshProfile, signOut } = useAuth();
  const [hint, setHint] = useState<string | null>(null);
  const [needsPhone, setNeedsPhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const sentOnce = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = useCallback(async (newPhone?: string) => {
    setSending(true);
    setError(null);
    try {
      const r = await callFunction<{ phone_hint: string }>("otp-send", newPhone ? { phone: newPhone } : {});
      setHint(r.phone_hint);
      setNeedsPhone(false);
      setCode("");
      setCooldown(RESEND_SECONDS);
    } catch (e) {
      if (isSessionGone(e)) return; // signing out; the sign-in screen explains why
      if (e instanceof ApiError && e.code === "phone_required") setNeedsPhone(true);
      else setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }, []);

  useEffect(() => {
    if (sentOnce.current) return;
    sentOnce.current = true;
    send();
  }, [send]);

  async function verify(value = code) {
    if (value.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await callFunction("otp-verify", { code: value });
      await refreshProfile();
      markVerified();
    } catch (e) {
      if (isSessionGone(e)) return;
      setError(errorMessage(e));
      setCode("");
    } finally {
      setVerifying(false);
    }
  }

  const e164 = normalisePhone(phone);

  return (
    <FormScreen
      footer={
        needsPhone ? (
          <Button title="Send code" onPress={() => e164 && send(e164)} loading={sending} disabled={!e164} />
        ) : (
          <Button title="Verify" onPress={() => verify()} loading={verifying} disabled={code.length !== 6} />
        )
      }
    >
      <AuthHeader
        title="Verify it's you"
        subtitle={
          needsPhone
            ? "Add the mobile number we should text your sign-in codes to."
            : hint
              ? `Enter the 6-digit code we sent to ${hint}.`
              : "Sending a 6-digit code to your phone…"
        }
      />

      {error ? <InlineAlert message={error} /> : null}

      {needsPhone ? (
        <Animated.View entering={FadeInDown.duration(250)}>
          <TextField
            label="Mobile number"
            value={phone}
            onChangeText={setPhone}
            placeholder="+1 555 010 0005"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            autoFocus
          />
        </Animated.View>
      ) : (
        <Animated.View entering={FadeIn.duration(250)}>
          <CodeInput value={code} onChange={setCode} onComplete={verify} error={!!error} disabled={verifying} />
          <View style={styles.resendRow}>
            <Text style={styles.muted}>Didn't get it? </Text>
            {cooldown > 0 ? (
              <Text style={styles.muted}>Resend in {cooldown}s</Text>
            ) : (
              <Pressable onPress={() => send()} disabled={sending} hitSlop={10} accessibilityRole="button">
                <Text style={styles.link}>{sending ? "Sending…" : "Resend code"}</Text>
              </Pressable>
            )}
          </View>
        </Animated.View>
      )}

      <Pressable onPress={signOut} hitSlop={10} style={styles.switch} accessibilityRole="button">
        <Text style={styles.switchText}>Use a different account</Text>
      </Pressable>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  resendRow: { flexDirection: "row", justifyContent: "center", marginTop: spacing.xl },
  muted: { ...type.body, color: colors.textMuted },
  link: { ...type.bodyStrong, color: colors.brand },
  switch: { alignSelf: "center", marginTop: spacing.xxxl, paddingVertical: spacing.sm },
  switchText: { ...type.caption, color: colors.textMuted, textDecorationLine: "underline" },
});
