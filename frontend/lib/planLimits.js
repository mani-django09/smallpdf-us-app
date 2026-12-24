// lib/planLimits.js
// SINGLE SOURCE OF TRUTH for plan limits on the frontend.
//
// Used by: hooks/useFileSizeGuard, hooks/useBatchGuard, pages/pricing.js.
//
// The backend enforces the same numbers in:
//   backend/middleware/fileSizeLimiter.js  (size)
//   backend/middleware/batchLimiter.js     (file count)
//   backend/myFiles.js                     (retention)
//   backend/server.js multer               (100 MB hard cap per file, every plan)
// Run `node frontend/scripts/check-plan-limits.js` after changing any of them;
// it fails if the frontend and backend tables disagree.

const MB = 1024 * 1024

// Hard per-file cap enforced by multer for EVERY plan, Pro included.
export const MAX_FILE_MB = 100
export const MAX_FILE_BYTES = MAX_FILE_MB * MB

// Free guests + free accounts share this many conversions per day.
export const FREE_DAILY_CONVERSIONS = 5

// OCR PDF: free plan is capped by page count (paid = no page cap).
export const OCR_FREE_DAILY = 1
export const OCR_FREE_MAX_PAGES = 2

// How long finished files stay available (hours). Matches backend/myFiles.js.
export const RETENTION_HOURS = { free: 1, starter: 24, pro: 48, agency: 48, enterprise: 48 }

// Total upload size per request (all files combined), in MB.
// Any tool not listed falls back to the *_DEFAULT values.
export const FREE_DEFAULT_MB = 10
export const FREE_LIMITS_MB = {
  'ocr-pdf': 10, 'merge-pdf': 25, 'split-pdf': 10, 'compress-pdf': 20, 'unlock-pdf': 10,
  'pdf-to-text': 10,
  'organize-pdf': 10,
  'add-page-numbers': 10,
  'rotate-pdf': 10, 'protect-pdf': 10, 'redact-pdf': 10, 'edit-pdf': 10,
  'word-to-pdf': 5, 'ppt-to-pdf': 5, 'excel-to-pdf': 5, 'pdf-to-word': 5, 'pdf-to-ppt': 5, 'pdf-to-excel': 5,
  'pdf-to-jpg': 5, 'pdf-to-png': 5, 'jpg-to-pdf': 5, 'png-to-pdf': 5, 'webp-to-png': 5, 'png-to-webp': 5,
  'heic-to-jpg': 10, 'heic-to-png': 10, 'compress-image': 15,
}

export const STARTER_DEFAULT_MB = 100
export const STARTER_LIMITS_MB = {
  'ocr-pdf': 100, 'merge-pdf': 200, 'split-pdf': 100, 'compress-pdf': 100, 'unlock-pdf': 100,
  'pdf-to-text': 100,
  'organize-pdf': 100,
  'add-page-numbers': 100,
  'rotate-pdf': 100, 'protect-pdf': 100, 'redact-pdf': 100, 'edit-pdf': 100,
  'word-to-pdf': 20, 'ppt-to-pdf': 20, 'excel-to-pdf': 20, 'pdf-to-word': 20, 'pdf-to-ppt': 20, 'pdf-to-excel': 20,
  'pdf-to-jpg': 20, 'pdf-to-png': 20, 'jpg-to-pdf': 20, 'png-to-pdf': 20, 'webp-to-png': 20, 'png-to-webp': 20,
  'heic-to-jpg': 40, 'heic-to-png': 40, 'compress-image': 20,
}

const toBytes = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v * MB]))
export const FREE_LIMITS = toBytes(FREE_LIMITS_MB)
export const STARTER_LIMITS = toBytes(STARTER_LIMITS_MB)
export const FREE_DEFAULT = FREE_DEFAULT_MB * MB
export const STARTER_DEFAULT = STARTER_DEFAULT_MB * MB

// Files per batch. pro/ent 999 = no practical cap (shown as "Unlimited").
export const BATCH_LIMITS = {
  'ocr-pdf':        { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'merge-pdf':      { free: 2,  starter: 10, pro: 999, ent: 999 },
  'split-pdf':      { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'compress-pdf':   { free: 2,  starter: 10, pro: 10,  ent: 10  },
  'unlock-pdf':     { free: 5,  starter: 10, pro: 20,  ent: 20  },
  'word-to-pdf':    { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'ppt-to-pdf':     { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'excel-to-pdf':   { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'pdf-to-word':    { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'pdf-to-ppt':     { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'pdf-to-excel':   { free: 1,  starter: 10, pro: 10,  ent: 10  },
  'pdf-to-jpg':     { free: 2,  starter: 10, pro: 10,  ent: 10  },
  'jpg-to-pdf':     { free: 2,  starter: 10, pro: 20,  ent: 20  },
  'png-to-pdf':     { free: 5,  starter: 10, pro: 20,  ent: 20  },
  'compress-image': { free: 2,  starter: 10, pro: 20,  ent: 20  },
  'webp-to-png':    { free: 2,  starter: 10, pro: 20,  ent: 20  },
  'png-to-webp':    { free: 2,  starter: 10, pro: 20,  ent: 20  },
  'heic-to-jpg':    { free: 5,  starter: 10, pro: 20,  ent: 20  },
  'heic-to-png':    { free: 5,  starter: 10, pro: 20,  ent: 20  },
  'pdf-to-text':     { free: 1,  starter: 10, pro: 20,  ent: 20  },
  'organize-pdf':     { free: 1,  starter: 10, pro: 20,  ent: 20  },
  'add-page-numbers':     { free: 1,  starter: 10, pro: 20,  ent: 20  },
  'rotate-pdf':     { free: 1,  starter: 10, pro: 20,  ent: 20  },
  'protect-pdf':    { free: 1,  starter: 10, pro: 20,  ent: 20  },
}

// Pricing-table tools (display name -> tool key) in the three groups shown on /pricing.
export const PRICING_TOOL_GROUPS = [
  { groupKey: 'pdfTools', tools: [
    ['OCR PDF', 'ocr-pdf'], ['Merge PDF', 'merge-pdf'], ['Split PDF', 'split-pdf'], ['Compress PDF', 'compress-pdf'],
    ['PDF to Text', 'pdf-to-text'], ['Organize PDF', 'organize-pdf'], ['Add Page Numbers', 'add-page-numbers'],
    ['Rotate PDF', 'rotate-pdf'], ['Unlock PDF', 'unlock-pdf'], ['Protect PDF', 'protect-pdf'],
    ['Sign PDF', 'sign-pdf'], ['Add Watermark', 'add-watermark-pdf'],
    ['Redact PDF', 'redact-pdf'], ['Edit PDF', 'edit-pdf'],
  ] },
  { groupKey: 'officeConversions', tools: [
    ['Word → PDF', 'word-to-pdf'], ['PPT → PDF', 'ppt-to-pdf'], ['Excel → PDF', 'excel-to-pdf'],
    ['PDF → Word', 'pdf-to-word'], ['PDF → PPT', 'pdf-to-ppt'], ['PDF → Excel', 'pdf-to-excel'],
  ] },
  { groupKey: 'imageTools', tools: [
    ['PDF → JPG', 'pdf-to-jpg'], ['PDF → PNG', 'pdf-to-png'], ['JPG → PDF', 'jpg-to-pdf'], ['PNG → PDF', 'png-to-pdf'],
    ['WebP → PNG', 'webp-to-png'], ['PNG → WebP', 'png-to-webp'], ['Compress Image', 'compress-image'],
    ['HEIC → JPG', 'heic-to-jpg'], ['HEIC → PNG', 'heic-to-png'],
  ] },
]

// ── Resolvers ────────────────────────────────────────────────────────────────
export function planKey(user) {
  const p = user?.plan
  if (p === 'agency' || p === 'enterprise') return 'ent'
  if (p === 'pro' || p === 'starter') return p
  return 'free'
}

// Max files per batch for a tool on a plan key ('free' | 'starter' | 'pro' | 'ent'), or null if untracked.
export function maxFilesFor(tool, plan) {
  const l = BATCH_LIMITS[tool]
  return l ? l[plan] : null
}

// Combined-size cap (MB) for a plan, or null when the plan has no combined cap
// (Pro/Agency: only the per-file MAX_FILE_MB applies).
export function totalMbFor(tool, plan) {
  if (plan === 'pro' || plan === 'ent') return null
  if (plan === 'starter') return STARTER_LIMITS_MB[tool] ?? STARTER_DEFAULT_MB
  return FREE_LIMITS_MB[tool] ?? FREE_DEFAULT_MB
}

export function retentionSummary(t) {
  return [['free', t('common.free')], ['starter', 'Starter'], ['pro', 'Pro']].map(([plan, label]) => {
    const hours = retentionHoursFor(plan)
    return label + ' ' + t(hours === 1 ? 'account.files.hour1' : 'account.files.hours' + hours)
  }).join(' · ')
}

export function retentionHoursFor(plan) {
  return RETENTION_HOURS[plan === 'ent' ? 'agency' : plan] ?? RETENTION_HOURS.free
}

// Everything the upload box / pricing table needs about one tool on one plan.
export function describeLimits(tool, plan) {
  const local = tool === 'sign-pdf' || tool === 'add-watermark-pdf'
  const totalMb = totalMbFor(tool, plan)
  const maxFiles = maxFilesFor(tool, plan)
  return {
    totalMb,                                       // null = no combined cap
    perFileMb: Math.min(MAX_FILE_MB, totalMb ?? MAX_FILE_MB),
    maxFiles: local ? 1 : maxFiles,                                      // null = single-file tool / untracked
    unlimitedFiles: maxFiles != null && maxFiles >= 999,
    retentionHours: local ? null : retentionHoursFor(plan),
    ocrMaxPages: tool === 'ocr-pdf' && plan === 'free' ? OCR_FREE_MAX_PAGES : null,
    dailyConversions: plan === 'free'
      ? (tool === 'ocr-pdf' ? OCR_FREE_DAILY : FREE_DAILY_CONVERSIONS)
      : null,
  }
}
