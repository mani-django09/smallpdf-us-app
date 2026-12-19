# International checkout

Deploy backend and frontend together. Keep all Lemon Squeezy credentials, variant IDs, webhooks and subscription rows. Back up the database first. Check for test subscriptions in production and reconcile them against real purchases before switching. Never bulk-reset paid plans.

## Live setup

In the Dodo live dashboard create recurring USD products matching the pricing page. Each cell needs its own ID.

| Backend variable | Standard price | Same variable with _IDN suffix |
| --- | ---: | ---: |
| DODO_PRODUCT_STARTER_MONTHLY | $9 | $5 |
| DODO_PRODUCT_STARTER_YEARLY | $90 | $50 |
| DODO_PRODUCT_PRO_MONTHLY | $19 | $9.50 |
| DODO_PRODUCT_PRO_YEARLY | $190 | $95 |

Configure the live webhook at https://smallpdf.us/api/dodo/webhook for subscription.active, subscription.renewed, subscription.updated, subscription.plan_changed, subscription.cancelled, subscription.expired, subscription.failed, subscription.on_hold, payment.succeeded and payment.failed. Keep the raw request body and webhook headers intact.

Set DODO_MODE=live, DODO_API_KEY, DODO_WEBHOOK_SECRET (the live endpoint signing secret), FRONTEND_URL=https://smallpdf.us and the product IDs in the backend secret store. Restart the backend. Never put secrets in NEXT_PUBLIC variables.

## Verification

Check https://smallpdf.us/api/dodo/config for mode live, liveReady true and indonesiaReady true. Each region keeps Lemon Squeezy until its set is configured. These flags only check configuration presence and ID consistency. Verify actual prices, currency and recurrence on hosted checkout before charging. Never retry an uncertain charge through another gateway.

Use a separate test database and localhost FRONTEND_URL for simulated payments. Run node backend/tests/dodoMigration.test.js with Node 22.20+. Verify webhook delivery, access after token refresh, invoices and scheduled cancellation. Check a legacy account still has its original expiry and billing portal. India uses Razorpay.

## Legacy subscribers

Reconcile active and cancelled paid-through subscriptions against the provider before renewals stop. Preserve access through the paid period. Arrange a provider-supported migration or invite customers to authorize a new subscription after their current one ends. Do not assume stored cards or recurring mandates transfer automatically.
