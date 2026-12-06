// MDJ Digital Gold - Razorpay webhook (deploy with verify_jwt = false; Razorpay signs the body).
// Configure in Razorpay Dashboard > Webhooks: URL = <SUPABASE_URL>/functions/v1/razorpay-webhook,
// events: payment.captured, payment.failed, order.paid. Secret -> RAZORPAY_WEBHOOK_SECRET.
// Safe to receive the same event many times: events are stored once and confirm_payment is idempotent.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  if (!SECRET) return new Response("Webhook secret not configured", { status: 503 });
  const raw = await req.text();
  const sig = req.headers.get("x-razorpay-signature") ?? "";
  const expected = await hmacHex(SECRET, raw);
  let valid = sig.length === expected.length;
  for (let i = 0; valid && i < sig.length; i++) if (sig[i] !== expected[i]) valid = false;

  let evt: any;
  try { evt = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const pay = evt?.payload?.payment?.entity ?? {};
  const eventId = req.headers.get("x-razorpay-event-id") ?? `${evt.event}:${pay.id ?? evt?.payload?.order?.entity?.id}`;

  const { data: inserted, error: insErr } = await admin.from("payment_events").insert({
    gateway: "razorpay", event_id: eventId, event_type: evt.event ?? "unknown",
    gateway_order_id: pay.order_id ?? evt?.payload?.order?.entity?.id ?? null,
    gateway_payment_id: pay.id ?? null, payload: evt, signature_valid: valid,
  }).select("id").maybeSingle();

  if (insErr && insErr.code === "23505") return new Response("duplicate ignored", { status: 200 });
  if (insErr) return new Response(insErr.message, { status: 500 });
  if (!valid) return new Response("invalid signature", { status: 401 });

  let result = "ignored";
  if ((evt.event === "payment.captured" || evt.event === "order.paid") && pay.order_id && pay.status === "captured") {
    const { data, error } = await admin.rpc("confirm_payment", {
      p_gateway_order_id: pay.order_id, p_gateway_payment_id: pay.id, p_amount_paise: pay.amount,
    });
    result = error ? `error: ${error.message}` : data?.result ?? "ok";
  } else if (evt.event === "payment.failed") {
    // Not final: the customer may retry on the same Razorpay order. Recorded for support only.
    result = "recorded_failed_attempt";
  }
  await admin.from("payment_events").update({ processed: !result.startsWith("error"), process_result: result }).eq("id", inserted!.id);
  return new Response(JSON.stringify({ result }), { status: 200, headers: { "Content-Type": "application/json" } });
});
