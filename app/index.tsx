import { Redirect } from "expo-router";
import { useAuth } from "../src/providers/AuthProvider";

/** Entry point: sends each user to the right place for their state and role. */
export default function Index() {
  const { session, profile, verified } = useAuth();
  if (!session) return <Redirect href="/sign-in" />;
  if (!verified || !profile) return <Redirect href="/verify" />;
  return <Redirect href={profile.role === "driver" ? "/deliveries" : "/shop"} />;
}
