import { HttpError, json, readJson, serve } from "../_shared/http.ts";
import { requireCaller } from "../_shared/supabase.ts";
import { cancelOrder } from "../_shared/payments.ts";
import { cancelDeps } from "../_shared/deps.ts";

serve(async (req) => {
  const caller = await requireCaller(req, { verified: true });
  if (caller.role !== "customer") throw new HttpError(403, "forbidden");

  const body = await readJson(req);
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  const outcome = await cancelOrder(orderId, caller.userId, cancelDeps);
  return json({ outcome });
});
