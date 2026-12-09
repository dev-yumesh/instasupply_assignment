import Stripe from "npm:stripe@17";
import { env } from "./supabase.ts";

let _stripe: Stripe | null = null;

export function stripe(): Stripe {
  _stripe ??= new Stripe(env("STRIPE_SECRET_KEY"), {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
  });
  return _stripe;
}

export const cryptoProvider = Stripe.createSubtleCryptoProvider();
