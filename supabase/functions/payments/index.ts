// MDJ Digital Gold - payments edge function (TEST MODE).
// POST { action: "create", quote_id }            -> locks price into an order, creates Razorpay order
// POST { action: "verify", order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature }
// POST { action: "mock_pay", order_id }           -> only when Razorpay keys are NOT set (sandbox demo)
// POST { action: "status", order_id }
// Gold is credited ONLY by confirm_payment() in the database, after the gateway confirms the amount.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RZP_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const RZP_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";
const MOCK = !RZP_KEY_ID || !RZP_SECRET;

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function rzp(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: "Basic " + btoa(`${RZP_KEY_ID}:${RZP_SECRET}`), ...(init.headers ?? {}) },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.description ?? `Razorpay error ${res.status}`);
  return body;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: authHeader } } });
  const admin = createClient(SUPABASE_URL, SERVICE);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Please sign in" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  // Load an order that belongs to this user (RLS enforces ownership).
  const myOrder = async (id: string) => {
    const { data } = await userClient.from("orders").select("*").eq("id", id).maybeSingle();
    return data;
  };

  try {
    switch (body.action) {
      case "create": {
        const { data: order, error } = await userClient.rpc("create_order", { p_quote_id: body.quote_id });
        if (error) return json({ error: error.message }, 400);
        if (!order || !order.id) return json({ error: "Price lock expired. Please get a new price.", code: "quote_expired" }, 409);

        let gatewayOrderId: string;
        if (MOCK) {
          gatewayOrderId = `mock_${order.id}`;
        } else {
          const rz = await rzp("/orders", {
            method: "POST",
            body: JSON.stringify({
              amount: Math.round(Number(order.total_inr) * 100), currency: "INR", receipt: order.order_no,
              notes: { order_id: order.id, grams: String(order.grams) },
            }),
          });
          gatewayOrderId = rz.id;
        }
        const { error: upErr } = await admin.from("orders").update({ gateway_order_id: gatewayOrderId, updated_at: new Date().toISOString() })
          .eq("id", order.id).eq("status", "payment_pending");
        if (upErr) return json({ error: upErr.message }, 500);

        return json({
          mode: MOCK ? "mock" : "razorpay",
          order_id: order.id, order_no: order.order_no,
          amount_paise: Math.round(Number(order.total_inr) * 100), currency: "INR",
          grams: order.grams, rate: order.buy_rate_per_g,
          razorpay_key_id: MOCK ? null : RZP_KEY_ID, razorpay_order_id: gatewayOrderId,
          prefill: { contact: user.phone ?? "" },
        });
      }

      case "verify": {
        if (MOCK) return json({ error: "Gateway not configured" }, 400);
        const order = await myOrder(body.order_id);
        if (!order || order.gateway_order_id !== body.razorpay_order_id) return json({ error: "Order not found" }, 404);
        const expected = await hmacHex(RZP_SECRET, `${body.razorpay_order_id}|${body.razorpay_payment_id}`);
        if (!safeEqual(expected, String(body.razorpay_signature ?? ""))) return json({ error: "Payment signature invalid" }, 400);
        // Ask Razorpay for the real amount and status. Never trust the client.
        const pay = await rzp(`/payments/${body.razorpay_payment_id}`);
        if (pay.order_id !== order.gateway_order_id) return json({ error: "Payment does not match order" }, 400);
        if (pay.status !== "captured") return json({ status: "payment_received_processing", detail: pay.status });
        const { data, error } = await admin.rpc("confirm_payment", {
          p_gateway_order_id: pay.order_id, p_gateway_payment_id: pay.id, p_amount_paise: pay.amount,
        });
        if (error) return json({ error: error.message }, 500);
        return json(data);
      }

      case "mock_pay": {
        if (!MOCK) return json({ error: "Mock payments are disabled when Razorpay is configured" }, 400);
        const { data: testMode } = await admin.rpc("setting", { p_key: "test_mode" });
        if (testMode !== true) return json({ error: "Mock payments only in test mode" }, 400);
        const order = await myOrder(body.order_id);
        if (!order) return json({ error: "Order not found" }, 404);
        if (body.simulate === "fail") {
          await admin.rpc("mark_order_failed", { p_gateway_order_id: order.gateway_order_id, p_reason: "mock_payment_failed" });
          return json({ result: "failed" });
        }
        const { data, error } = await admin.rpc("confirm_payment", {
          p_gateway_order_id: order.gateway_order_id, p_gateway_payment_id: `mockpay_${crypto.randomUUID()}`,
          p_amount_paise: Math.round(Number(order.total_inr) * 100),
        });
        if (error) return json({ error: error.message }, 500);
        return json(data);
      }

      case "status": {
        const order = await myOrder(body.order_id);
        if (!order) return json({ error: "Order not found" }, 404);
        return json({ status: order.status, order });
      }

      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
