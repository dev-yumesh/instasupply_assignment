import { useRef, useState } from "react";
import { StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { Link } from "expo-router";
import { supabase } from "../../src/lib/supabase";
import { FormScreen } from "../../src/components/ui/Screen";
import { TextField } from "../../src/components/ui/TextField";
import { Button } from "../../src/components/ui/Button";
import { InlineAlert } from "../../src/components/ui/InlineAlert";
import { AuthHeader } from "../../src/components/Brand";
import { normalisePhone } from "../../src/lib/phone";
import { colors, spacing, type } from "../../src/theme";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<TextInputInstance>(null);
  const phoneRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const e164 = normalisePhone(phone);
  const errors = {
    name: name.trim().length < 2 ? "Enter your name." : null,
    email: /^\S+@\S+\.\S+$/.test(email.trim()) ? null : "Enter a valid email.",
    phone: e164 ? null : "Enter a valid phone number.",
    password:
      password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password)
        ? null
        : "At least 8 characters, with letters and numbers.",
  };
  const valid = !Object.values(errors).some(Boolean);

  async function submit() {
    setTouched(true);
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { data: { full_name: name.trim(), phone: e164 } },
    });
    setBusy(false);
    if (e) {
      setError(
        /already registered|exists/i.test(e.message)
          ? "An account with this email already exists. Try signing in."
          : e.message,
      );
    }
  }

  return (
    <FormScreen>
      <AuthHeader title="Create account" subtitle="We'll text a code to your phone to keep your account secure." />

      {error ? <InlineAlert message={error} /> : null}

      <TextField
        label="Full name"
        value={name}
        onChangeText={setName}
        placeholder="Jordan Lee"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
        submitBehavior="submit"
        error={touched ? errors.name : null}
        maxLength={80}
      />
      <TextField
        ref={emailRef}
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
        onSubmitEditing={() => phoneRef.current?.focus()}
        submitBehavior="submit"
        error={touched ? errors.email : null}
      />
      <TextField
        ref={phoneRef}
        label="Mobile number"
        value={phone}
        onChangeText={setPhone}
        placeholder="+1 555 010 0005"
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        submitBehavior="submit"
        error={touched ? errors.phone : null}
        hint="Used only for sign-in codes."
      />
      <TextField
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        placeholder="At least 8 characters"
        secureToggle
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={touched ? errors.password : null}
      />

      <Button title="Create account" onPress={submit} loading={busy} style={styles.cta} />

      <View style={styles.footer}>
        <Text style={styles.muted}>Already have an account? </Text>
        <Link href="/sign-in" replace style={styles.link} accessibilityRole="link">
          Sign in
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
