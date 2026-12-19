// components/DailyLimitModal.js
// Shown when a free/guest user hits the daily conversion limit.
// Guests and free accounts get the same 5 uses/day, so both see the same
// "Upgrade to Pro for unlimited" message (signing up no longer adds uses).

import { useEffect, useState } from "react"
import Link from "next/link"
import { USD_PRICES_ID, IDR_PRICES, rupiahEstimate } from "../lib/indonesiaPricing"
import { Zap, Clock, ArrowRight, X, Flame, PlayCircle, CheckCircle2, Loader2 } from "lucide-react"
import { useTranslations } from "../lib/i18n"
import { track } from "../lib/funnel"
import { useAuth } from "../context/AuthContext"
import { getApiUrl } from "../lib/getApiUrl"
import { showRewardedAd } from "../lib/rewardedAd"

// Starter = the cheapest plan with no daily cap, so it is what we offer here.
// Prices MUST match pages/pricing.js (INR_PRICES / USD_PRICES_ID / IDR_PRICES /
// PLANS) — the region is detected the same way (browser timezone), so the price
// shown here is the price the pricing page's checkout will charge.
const STARTER_PRICE = {
  india:     { main: "₹399",  perDay: "₹13" },
  indonesia: {
    main: "$" + USD_PRICES_ID.starter.monthly,
    local: rupiahEstimate(IDR_PRICES.starter.monthly),
    perDay: "Rp " + Math.round(IDR_PRICES.starter.monthly / 30).toLocaleString("id-ID"),
  },
  default:   { main: "$9",    perDay: "$0.30" },
}

function detectRegion() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (["Asia/Kolkata", "Asia/Calcutta"].includes(tz)) return "india"
    if (["Asia/Jakarta", "Asia/Pontianak", "Asia/Makassar", "Asia/Jayapura"].includes(tz)) return "indonesia"
  } catch { /* fall through */ }
  return "default"
}

// Asia + Africa (browser timezone Asia/*, Africa/*, Indian/* = Maldives, Mauritius,
// Seychelles, Comoros...): visitors there rarely buy but do watch ads, so the
// free "watch an ad" option comes first, like on /id/.
function isAdFirstZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""
    return /^(Asia|Africa|Indian)\//.test(tz)
  } catch { return false }
}

export default function DailyLimitModal({ isOpen, onClose, onRetry = null, isGuest = false, limit = 5, resetHr = "00:00 UTC", toolName = "" }) {
  const { t, locale } = useTranslations()
  // /id/ visitors and anyone in Asia/Africa (by timezone) almost never buy but
  // do watch an ad: for them the free "watch an ad" option comes first and big,
  // the Starter offer moves below it.
  const [adZone, setAdZone] = useState(false)
  const adFirst = locale === "id" || adZone
  const { user } = useAuth()
  const [region, setRegion] = useState("default")
  useEffect(() => { setRegion(detectRegion()); setAdZone(isAdFirstZone()) }, [])
  // Rewarded ad: idle | loading | granted | nofill | out (no bonus left today)
  const [reward, setReward] = useState("idle")
  const [bonusLeft, setBonusLeft] = useState(null)
  useEffect(() => { if (isOpen && reward !== "loading") setReward("idle") }, [isOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  // Funnel: count each time the popup actually opens.
  useEffect(() => { if (isOpen) track("limit_shown", { u: user ? 1 : 0, src: toolName || null }) }, [isOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!isOpen) return null

  // "Watch an ad, get 1 more conversion". The server hands out a signed one-time token first and
  // only accepts it back after a few seconds (see backend/rewardedBonus.js), max 3 a day.
  const watchAd = async () => {
    if (reward === "loading") return
    setReward("loading")
    track("reward_click", { u: user ? 1 : 0, src: toolName || null })
    try {
      const api = getApiUrl()
      const startRes = await fetch(`${api}/api/rewarded/start`, { method: "POST" })
      const start = await startRes.json().catch(() => ({}))
      if (!startRes.ok || !start.token) { setBonusLeft(0); setReward("out"); return }
      const startedAt = Date.now()
      const result = await showRewardedAd({ onShown: () => track("reward_shown", { u: user ? 1 : 0 }) })
      if (result !== "granted") {
        if (result === "closed") { setReward("idle"); return }
        track("reward_nofill", { u: user ? 1 : 0, r: result })
        setReward("nofill")
        return
      }
      // The server refuses tokens younger than 8 s; a real ad is longer, but never race it.
      const wait = 8500 - (Date.now() - startedAt)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      const grantRes = await fetch(`${api}/api/rewarded/grant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: start.token }),
      })
      const grant = await grantRes.json().catch(() => ({}))
      if (grantRes.ok && grant.ok) {
        track("reward_granted", { u: user ? 1 : 0 })
        setBonusLeft(grant.left)
        setReward("granted")
      } else {
        setBonusLeft(0)
        setReward("out")
      }
    } catch {
      setReward("nofill")
    }
  }

  // The API falls back to the English words "midnight UTC"
  const resetTime = resetHr === "midnight UTC" ? "00:00 UTC" : resetHr

  const price = STARTER_PRICE[region]
  // Logged-in users go straight to checkout (pricing page autostart picks the
  // right gateway for their region); guests sign up first and are sent back to
  // the same autostart URL. src=limit lets us count these in the nginx log.
  const resume = "/pricing?plan=starter&interval=monthly&autostart=1&src=limit"
  const checkoutHref = user
    ? resume
    : `/auth/signup?plan=starter&interval=monthly&redirect=${encodeURIComponent(resume)}`

  // Free alternative to buying: a rewarded ad unlocks one more conversion.
  // primary = the big orange button (adFirst), otherwise the grey outline one.
  const rewardBlock = (
    <>
            {reward !== "granted" && reward !== "out" && (
              <button
                onClick={watchAd}
                disabled={reward === "loading"}
                className={adFirst
                  ? "flex items-center justify-center gap-2 w-full bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 disabled:opacity-60 text-white font-bold py-3 rounded-xl transition-all shadow-md shadow-orange-200 text-sm"
                  : "flex items-center justify-center gap-2 w-full border-2 border-gray-200 hover:border-orange-300 hover:bg-orange-50 disabled:opacity-60 text-gray-800 font-semibold py-2.5 rounded-xl transition-colors text-sm"}
              >
                {reward === "loading"
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <PlayCircle className={adFirst ? "w-4 h-4 text-white" : "w-4 h-4 text-orange-500"} />}
                {reward === "loading" ? t("limits.daily.reward.loading") : t("limits.daily.reward.cta")}
              </button>
            )}
            {reward === "nofill" && (
              <p className="text-xs text-center text-gray-500">{t("limits.daily.reward.nofill")}</p>
            )}
            {reward === "out" && (
              <p className="text-xs text-center text-gray-500">{t("limits.daily.reward.out")}</p>
            )}
            {reward === "granted" && bonusLeft === 0 && (
              <p className="text-xs text-center text-gray-500">{t("limits.daily.reward.out")}</p>
            )}

    </>
  )

  return (
    // Mobile: extra bottom padding keeps the popup above Google's bottom anchor ad, and
    // max-h + overflow-y-auto lets it scroll on short screens (360x640 minus the browser bar)
    // instead of being cut off top and bottom with the close button out of reach.
    <div className="fixed inset-0 z-[9999] flex items-center justify-center px-4 pt-4 pb-20 sm:p-4" role="dialog" aria-modal="true">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-sm max-h-full overflow-x-hidden overflow-y-auto overscroll-contain">
        {/* Top gradient bar */}
        <div className="h-1.5 bg-gradient-to-r from-orange-400 via-red-500 to-pink-500" />

        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 transition-colors"
          aria-label={t("limits.close")}
        >
          <X className="w-4 h-4 text-gray-500" />
        </button>

        <div className="p-6">
          {/* Icon + heading */}
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-400 to-red-500 flex items-center justify-center shadow-lg shadow-orange-200 flex-shrink-0">
              <Flame className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 className="text-[17px] font-extrabold text-gray-900 leading-tight">
                {t("limits.daily.title")}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {t("limits.daily.resets", { time: resetTime })}
              </p>
            </div>
          </div>

          {reward === "granted" && (
            <div className="bg-green-50 border border-green-200 rounded-2xl p-4 mb-5 text-center">
              <CheckCircle2 className="w-8 h-8 text-green-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-gray-900">{t("limits.daily.reward.granted")}</p>
              {/* With onRetry, Continue runs the conversion itself; without it the visitor must click convert again */}
              {!onRetry && <p className="text-xs text-gray-600 mt-1">{t("limits.daily.reward.tryAgain")}</p>}
              <button
                onClick={() => { onClose(); if (onRetry) onRetry() }}
                className="mt-3 w-full bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
              >
                {t("limits.daily.reward.continue")}
              </button>
            </div>
          )}

          {/* Body */}
          <p className="text-sm text-gray-600 leading-relaxed mb-5">
            {t("limits.daily.body", { limit })}
          </p>

          {adFirst && reward !== "granted" && <div className="space-y-2.5 mb-5">{rewardBlock}</div>}

          {/* Starter offer: price in the visitor's region + what it removes */}
          <div className="bg-gradient-to-br from-orange-50 to-amber-50 rounded-2xl p-4 mb-5 border border-orange-100">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <p className="text-sm font-extrabold text-gray-900">Starter</p>
              <p className="text-right">
                <span className="text-2xl font-extrabold text-gray-900">{price.main}</span>
                <span className="text-xs text-gray-500">{t("limits.daily.perMonth")}</span>
              </p>
            </div>
            <p className="text-xs text-gray-500 mb-3 text-right">
              {price.local ? `${price.local} · ` : ""}{t("limits.daily.perDay", { price: price.perDay })}
            </p>
            <ul className="space-y-1.5">
              {[t("limits.daily.features.0"), t("limits.daily.features.3"), t("limits.daily.cancelAnytime")].map((f, i) => (
                <li key={i} className="flex items-center gap-2 text-xs text-gray-700">
                  <div className="w-4 h-4 rounded-full bg-gradient-to-br from-orange-400 to-red-500 flex items-center justify-center flex-shrink-0">
                    <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 12 12">
                      <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>
                  {f}
                </li>
              ))}
            </ul>
          </div>

          {/* CTAs */}
          <div className="space-y-2.5">
            <Link
              href={checkoutHref}
              onClick={() => { track("limit_cta", { plan: "starter", interval: "monthly", u: user ? 1 : 0, src: "limit" }); onClose() }}
              className={adFirst
                ? "flex items-center justify-center gap-2 w-full border-2 border-orange-300 hover:bg-orange-50 text-orange-700 font-bold py-2.5 rounded-xl transition-colors text-sm"
                : "flex items-center justify-center gap-2 w-full bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-bold py-3 rounded-xl transition-all shadow-md shadow-orange-200 text-sm"}
            >
              <Zap className="w-4 h-4" />
              {t("limits.daily.cta", { price: price.main })}
              <ArrowRight className="w-4 h-4" />
            </Link>

            {!adFirst && rewardBlock}

            <Link
              href="/pricing?src=limit"
              onClick={() => { track("limit_all_plans", { u: user ? 1 : 0, src: "limit" }); onClose() }}
              className="block w-full text-center text-xs font-semibold text-orange-600 hover:text-orange-700 py-1"
            >
              {t("limits.daily.allPlans")}
            </Link>

            <button
              onClick={onClose}
              className="w-full text-xs text-gray-400 hover:text-gray-600 transition-colors py-1"
            >
              {t("limits.daily.comeBack")}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
