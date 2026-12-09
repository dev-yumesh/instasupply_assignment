import { useRef, useState } from "react";
import { StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { Link } from "expo-router";
import { supabase } from "../../src/lib/supabase";
import { useAuth } from "../../src/providers/AuthProvider";
import { FormScreen } from "../../src/components/ui/Screen";
import { TextField } from "../../src/components/ui/TextField";
import { Button } from "../../src/components/ui/Button";
import { InlineAlert } from "../../src/components/ui/InlineAlert";
import { AuthHeader } from "../../src/components/Brand";
import { colors, spacing, type } from "../../src/theme";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);
  const { notice, clearNotice } = useAuth();

  const canSubmit = /\S+@\S+\.\S+/.test(email.trim()) && password.length > 0;

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    clearNotice();
    const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (e) {
      setError(
        e.message === "Invalid login credentials" ? "Email or password is incorrect." : "We couldn't sign you in. Please try again.",
      );
    }
    // On success the auth guard moves to phone verification.
  }

  return (
    <FormScreen>
      <AuthHeader title="Welcome back" subtitle="Order building supplies to your jobsite, or deliver them." />

      {error ? (
        <InlineAlert message={error} />
      ) : notice ? (
        <InlineAlert tone="info" message={notice} />
      ) : null}

      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="you@example.com"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        submitBehavior="submit"
      />
      <TextField
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        placeholder="Your password"
        secureToggle
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />

      <Button title="Continue" onPress={submit} loading={busy} disabled={!canSubmit} style={styles.cta} />

      <View style={styles.footer}>
        <Text style={styles.muted}>New to InstaSupply? </Text>
        <Link href="/sign-up" replace style={styles.link} accessibilityRole="link">
          Create an account
        </Link>
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  cta: { marginTop: spacing.sm },
  footer: { flexDirection: "row", justifyContent: "center", marginTop: spacing.xxl, flexWrap: "wrap" },
  muted: { ...type.body, color: colors.textMuted },
  link: { ...type.bodyStrong, color: colors.brand, paddingVertical: 4 },
});
