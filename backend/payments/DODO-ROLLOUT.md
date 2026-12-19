# International checkout

Deploy backend and frontend together. Keep all Lemon Squeezy credentials, variant IDs, webhooks and subscription rows. Back up the database first. Check for test subscriptions in production and reconcile them against real purchases before switching. Never bulk-reset paid plans.

## Live setup

Verify the four recurring USD products in LIVE_PRODUCTS in dodoRoutes.js against the dashboard. The standard environment variables below only supply sandbox products. Use the _IDN suffix for the four live Indonesia product IDs. Set all four together.

| Backend variable | Standard price | Same variable with _IDN suffix |
| --- | ---: | ---: |
| DODO_PRODUCT_STARTER_MONTHLY | $9 | $1.99 |
| DODO_PRODUCT_STARTER_YEARLY | $90 | $19.99 |
| DODO_PRODUCT_PRO_MONTHLY | $19 | $3.99 |
| DODO_PRODUCT_PRO_YEARLY | $190 | $39.99 |

Configure the live webhook at https://smallpdf.us/api/dodo/webhook for subscription.active, subscription.renewed, subscription.updated, subscription.plan_changed, subscription.cancelled, subscription.expired, subscription.failed, subscription.on_hold, payment.succeeded and payment.failed. Keep the raw request body and webhook headers intact.

Stage DODO_LIVE_API_KEY and DODO_LIVE_WEBHOOK_SECRET (the live endpoint signing secret) in the backend secret store while DODO_MODE=test. Keep the sandbox variables separate. After deploying both builds and verifying FRONTEND_URL=https://smallpdf.us, set DODO_MODE=live and restart the backend. Never put secrets in NEXT_PUBLIC variables.

## Verification

Check https://smallpdf.us/api/dodo/config for mode live, liveReady true and indonesiaReady true. Each region keeps Lemon Squeezy until its set is configured. These flags only check configuration presence and ID consistency. Verify actual prices, currency and recurrence on hosted checkout before charging. Never retry an uncertain charge through another gateway.

Use a separate test database and localhost FRONTEND_URL for simulated payments. Run node backend/tests/dodoMigration.test.js with Node 22.20+. Verify webhook delivery, access after token refresh, invoices and scheduled cancellation. Check a legacy account still has its original expiry and billing portal. India uses Razorpay.

## Legacy subscribers

Reconcile active and cancelled paid-through subscriptions against the provider before renewals stop. Preserve access through the paid period. Arrange a provider-supported migration or invite customers to authorize a new subscription after their current one ends. Do not assume stored cards or recurring mandates transfer automatically.

## Developer API subscriptions

Create six separate recurring USD products for the Developer API in the target Dodo environment. Set billing frequency to one month or one year, with recurring terms, fixed prices, and no trial, discounts or purchasing-power adjustment. Starter costs $4 monthly or $40 yearly, Business $12 or $120, and Enterprise $49 or $490. Enable payment.succeeded, refund.succeeded and the subscription lifecycle events on the existing /api/dodo/webhook endpoint.

Set API_DODO_SUBSCRIPTIONS to the matching DODO_MODE (test or live). Use the existing Dodo credentials and signing secret for that environment. In Admin → Developer API → Subscription plans → International, enter the matching Dodo product ID on each offer and publish it. Publishing validates its currency, price and billing frequency. India offers use their Razorpay plan IDs and the existing API_SUBSCRIPTIONS configuration. Test and live payment history use separate databases.

The API uses the reverse proxy's client IP to select the region. An unknown country sees USD. Existing subscriptions display their original currency when accessed from another region.
