# MDJ Digital Gold — live app (TEST environment)

Everything here runs on **test data only**. No real money moves until the go-live checklist at the end is complete.

| Part | What it is | Where |
|---|---|---|
| Backend | Supabase project **"MDJ Digital Gold (test)"**, Mumbai region, free plan | https://qsbvfxotwqszniafbedi.supabase.co |
| Database + rules | 21 tables, row-level security, all money logic in SQL functions | `supabase/migrations/` (already applied) |
| Payments | Edge functions `payments` and `razorpay-webhook` (deployed) | `supabase/functions/` |
| Customer app | Expo / React Native: Android, iPhone and web from one codebase | `customer-app/` |
| Staff panel | React web app for counter, rates, KYC, reconciliation | `admin-panel/` |

## How the pieces connect

```
Customer app ──(login OTP, read own data, call functions)──> Supabase (Postgres + Auth)
      │                                                           ▲
      └──(create order / verify payment)──> payments edge fn ─────┤ confirm_payment()
Razorpay ──(signed webhook)──────────────> razorpay-webhook fn ───┘  (only place gold is credited)
Staff panel ──(staff login, role-checked functions)──────────────> Supabase
```

Rules built into the database (cannot be bypassed from the apps):
- Price lock: a quote lasts 5 minutes and can be used once. Grams are rounded **down** to 0.0001 g.
- Gold is credited **only** after the gateway confirms the exact amount; repeated notifications never double-credit (tested).
- A1 structure by default: each purchase is a "lot" with a 365-day use-by date; redemptions use the earliest lot first. Switch `plan_structure` to `"A2"` in Settings for no use-by.
- Showroom redemption: staff create the bill → customer approves in the app and gets a 6-digit code → staff enter the code → gold is debited. The gold is put on hold while waiting, so two counters cannot use the same balance (tested).
- Returns: finance/admin can reverse a redemption; gold goes back to the original lots.
- Adjustments need two different people. The ledger and audit log are append-only.
- Cash out is built but **switched off** (`cash_out_enabled = false`) until counsel approves.
- Incident switches: `purchases_paused`, `redemptions_paused`.

## Try it now (10 minutes)

### Staff panel
```bash
cd admin-panel
npm install
npm run dev        # open http://localhost:5173
```
Sign in with the demo admin account (credentials were shared in the project thread).
To put it online: drag the `admin-panel` folder into Netlify (build command `npm run build`, publish `dist`, add the two `VITE_` variables from `.env.example`).

### Customer app on your phone
```bash
cd customer-app
npm install
npx expo start     # scan the QR code with the Expo Go app (Android) or the Camera (iPhone)
```
On the login screen tap **"Use test email login instead"** and use the demo customer account.
Then: Profile → accept terms → Complete KYC → (staff panel) KYC queue → Verify → Buy → Simulate successful payment.
Redeem: staff panel → Showroom counter → find mobile 9999900001 → fill the bill → send → approve in the app → type the code in the panel.

## Turn on real mobile OTP (still test)
Supabase dashboard → Authentication → Sign In / Providers → **Phone** → enable and choose an SMS provider
(Twilio, MessageBird, Vonage or Textlocal; for India you also need DLT-registered sender ID and template).
For free testing, add **Test phone numbers** there (e.g. `919999900003=123456`); no SMS is sent for those.

## Turn on Razorpay test mode
1. Create a Razorpay account in MDJ's name → switch to **Test mode** → Settings → API Keys → generate.
2. Supabase → Edge Functions → Secrets: add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (test keys).
3. Razorpay → Settings → Webhooks → URL `https://qsbvfxotwqszniafbedi.supabase.co/functions/v1/razorpay-webhook`,
   events `payment.captured`, `payment.failed`, `order.paid`, set a secret, and add it in Supabase as `RAZORPAY_WEBHOOK_SECRET`.
4. The app switches from "simulated payment" to the real Razorpay checkout automatically. Use Razorpay's test cards/UPI.

## Publish to the stores
1. Google Play Console account (one-time fee) and Apple Developer Program (yearly fee) in MDJ's name.
2. `npx eas-cli@latest login`, then `npx eas-cli build --platform android --profile preview` gives an installable test APK.
3. For release: `eas build --profile production` (sets `EXPO_PUBLIC_TEST_MODE=false`, hiding the test login), then `eas submit`.
4. Store listings need a privacy policy URL, a support contact, screenshots and, for Play, the Financial features declaration.

## Before any real money (go-live checklist)
- [ ] Written CA + lawyer opinion on A1 vs A2, GST treatment, deposit rules; update terms text in `customer-app/src/app/(tabs)/profile.tsx` and `plan_structure`.
- [ ] Vault, insurance, auditor and gold-hedging arrangements in place; daily physical-vs-ledger check.
- [ ] Separate **production** Supabase project on a paid plan (backups, no auto-pause), same migrations, new keys.
- [ ] Razorpay live keys + MDJ current account; settlement reconciliation owner named.
- [ ] Real showroom names, grievance officer contact, privacy policy, DLT SMS templates.
- [ ] Staff accounts with strong passwords + MFA for admin/finance; remove demo accounts.
- [ ] Encrypt bank account numbers and PAN at rest (pgsodium/Vault) and move KYC documents to private storage.
- [ ] Test cases passed: expired quote, duplicate webhook, payment success + allocation failure, simultaneous redemptions, POS down, refunds, returns. Zero unexplained reconciliation breaks for 2 weeks of pilot.
- [ ] Pilot in one showroom, daily huddle on payments, allocation, redemption, reconciliation, complaints.

## Notes
- Free Supabase projects pause after a week with no activity; un-pause from the dashboard.
- All rates (₹12,850 buy / ₹12,420 redemption) and showroom names are **placeholders**.
