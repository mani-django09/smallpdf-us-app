// Checkout funnel: how far would-be buyers get (popup → pricing → signup → checkout → paid).
// Data: GET /api/admin/dash/funnel (backend/admin/funnelTracking.js). Counts are unique browser
// sessions per step; events are sent from real click handlers, unlike the nginx src=limit hits.
import { useState } from "react"
import { Badge, Card, EmptyState, ErrorNote, RangeTabs, Skeleton, fmtNum, useAdminData } from "./adminUi"
import { formatIST, timeAgo } from "../../lib/adminTime"

const TONE = { signup_error: "red", checkout_error: "red", checkout_dismiss: "amber", payment_success: "green" }
const GW = { razorpay: "Razorpay", lemonsqueezy: "Lemon Squeezy", dodo: "Dodo" }

export default function FunnelCard({ api, token, onUnauthorized }) {
  const [range, setRange] = useState("7d")
  const { data, error, loading, reload } = useAdminData(api, `/funnel?range=${range}`, token, { interval: 120000, onUnauthorized })
  const steps = data?.steps || []
  const max = Math.max(1, ...steps.map((s) => s.visitors))

  return (
    <Card
      title="Checkout funnel"
      subtitle={data?.since ? `Unique browser sessions per step · tracking since ${formatIST(data.since)}` : "Unique browser sessions per step"}
      action={<RangeTabs value={range} onChange={setRange} />}
    >
      {loading && !data ? <Skeleton className="h-48" /> : error && !data ? <ErrorNote error={error} onRetry={reload} /> : !data?.since ? (
        <EmptyState title="No funnel events yet" hint="Events start arriving once visitors see the daily-limit popup or open the pricing page." />
      ) : (
        <div className="space-y-5">
          <ul className="space-y-1.5">
            {steps.map((s) => (
              <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[16rem_minmax(0,1fr)_auto] items-center gap-x-3 text-sm">
                <span className="text-slate-700 truncate" title={s.key}>{s.label}</span>
                <div className="hidden sm:block h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className={`h-full rounded-full ${TONE[s.key] === "red" ? "bg-red-400" : TONE[s.key] === "amber" ? "bg-amber-400" : TONE[s.key] === "green" ? "bg-emerald-500" : "bg-blue-500"}`} style={{ width: `${(s.visitors / max) * 100}%` }} />
                </div>
                <span className="text-right tabular-nums whitespace-nowrap">
                  <b className="text-slate-900">{fmtNum(s.visitors)}</b>
                  {Object.keys(s.byGateway).length > 0 && (
                    <span className="ml-2 text-[11px] text-slate-400">{Object.entries(s.byGateway).map(([g, n]) => `${GW[g] || g} ${n}`).join(" · ")}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>

          {data.errors.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">Signup and checkout errors</p>
              <ul className="space-y-1">
                {data.errors.map((e, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs"><Badge tone="red">{e.n}×</Badge><span className="text-slate-700 flex-1 break-words">{e.detail || "(no message)"}</span><span className="text-slate-400 whitespace-nowrap">{GW[e.gateway] || ""} · {timeAgo(e.last)}</span></li>
                ))}
              </ul>
            </div>
          )}

          <details>
            <summary className="text-xs font-semibold text-slate-500 cursor-pointer">Latest 30 events</summary>
            <div className="overflow-x-auto mt-2"><table className="min-w-full text-xs">
              <tbody className="divide-y divide-slate-100">{data.recent.map((r, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-3 text-slate-400 whitespace-nowrap" title={formatIST(r.created_at)}>{timeAgo(r.created_at)}</td>
                  <td className="py-1.5 pr-3"><Badge tone={TONE[r.step] || "slate"}>{r.step}</Badge></td>
                  <td className="py-1.5 pr-3 text-slate-600 whitespace-nowrap">{[r.plan, r.interval, GW[r.gateway]].filter(Boolean).join(" · ")}</td>
                  <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">{[r.country, r.logged_in ? "signed in" : "guest", r.src && `src=${r.src}`].filter(Boolean).join(" · ")}</td>
                  <td className="py-1.5 text-slate-500 break-words">{r.detail || ""}</td>
                </tr>))}</tbody>
            </table></div>
          </details>
        </div>
      )}
    </Card>
  )
}
