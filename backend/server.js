// server.js - Express Backend with Admin Panel, Activity Tracking & File Validation

// ── DOMMatrix polyfill — required by pdf-parse in Node.js environments ────────
if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = class DOMMatrix {
    constructor() { this.a=1;this.b=0;this.c=0;this.d=1;this.e=0;this.f=0; }
  }
}
if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = class ImageData {
    constructor(w, h) { this.width=w; this.height=h; this.data=new Uint8ClampedArray(w*h*4); }
  }
}
if (typeof globalThis.Path2D === 'undefined') {
  globalThis.Path2D = class Path2D {}
}

require('dotenv').config()

async function startServer() {
  const workerOnly = process.env.CONVERSION_ROLE === 'worker'
  const express = require("express")
  const multer = require("multer")
  const cors = require("cors")
  const path = require("path")
  const fs = require("fs")
  const crypto = require("crypto")
  const {
    databaseReady,
    dbRun,
    dbGet,
    dbAll,
    logActivityToDB,
    getActivityLogsFromDB,
    getStatsFromDB,
    cleanupOldAnalyticsData
  } = require('./database')
  await databaseReady
  const { router: authRouter } = require('./auth/authRoutes')
  const { batchLimiter } = require('./middleware/batchLimiter')
  const { fileSizeLimiter } = require('./middleware/fileSizeLimiter')
  const { virusScan } = require('./middleware/virusScan')
  const { optionalAuth } = require('./middleware/optionalAuth')
  const {
    router: myFilesRouter,
    initMyFilesTable,
    recordUserFile,
    startFileRetentionSweep,
  } = require('./myFiles')
  const { router: apiKeysRouter, initApiTables } = require('./api/apiKeys')
  const { router: apiV1Router } = require('./api/v1Routes')
  const {
    SQLiteRateStore,
    ocrCheckDaily,
    ocrIncrementDaily,
    cleanupExpiredRateLimits,
    dailyConversionLimiter,
  } = require('./middleware/sqliteRateStore')
  const { router: paymentRouter, webhookHandler, sendAbandonedCheckoutReminders, sendFreeUserNurtureReminders } = require('./payments/paymentRoutes')
  const { router: paypalRouter, paypalWebhookHandler } = require('./payments/paypalRoutes')
  const { router: lsRouter, webhookHandler: lsWebhookHandler } = require('./payments/lemonSqueezyRoutes')
  const { router: dodoRouter, webhookHandler: dodoWebhookHandler } = require('./payments/dodoRoutes')
  const { router: appProRouter } = require('./payments/appProRoutes')
  const helmet = require('helmet')
  const rateLimit = require('express-rate-limit')
  const { rateLimitKey } = require('./middleware/rateLimitKey')

  await initMyFilesTable()
  await initApiTables()
  const asyncJobs = require('./api/asyncJobs')
  await asyncJobs.initJobs()
  console.log('Database schema ready')

  const app = express()
  const PORT = process.env.PORT || 5011

  // Behind Cloudflare / reverse proxy — trust the first proxy hop so req.ip is correct
  app.set('trust proxy', 1)


  // Reject job IDs that could escape the storage directory (path traversal) or are malformed.
  function isSafeJobId(jobId) {
    return typeof jobId === "string" && /^[A-Za-z0-9._-]+$/.test(jobId) && !jobId.includes("..")
  }

  // Admin credentials (CHANGE THESE IN PRODUCTION!)
  // No built-in fallback credentials: a default password in the source code works
  // for anyone who has seen the code whenever .env is missing. Without both
  // variables the admin login is simply disabled.
  const ADMIN_USERNAME = process.env.ADMIN_USERNAME || ""
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || ""


  // Middleware
  app.use(cors({
  // localhost origins only on the (Windows) dev machine or when explicitly enabled
  // — both .env files say NODE_ENV=production. On the live server, credentials:true
  // + a localhost origin let any page on a visitor's localhost call the live API.
  origin: (process.platform === 'win32' || process.env.ALLOW_LOCALHOST_ORIGINS === '1')
    ? ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3006', 'http://localhost:3002', 'https://smallpdf.us', 'https://www.smallpdf.us']
    : ['https://smallpdf.us', 'https://www.smallpdf.us'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  exposedHeaders: ['X-Request-Id', 'X-Target-Reached'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id', 'X-Handoff-Secret']
}))
  // ⚠️ Razorpay webhook MUST be before express.json() — needs raw body
  app.use('/api/payments/webhook', express.raw({ type: 'application/json' }), webhookHandler)
  // ⚠️ PayPal webhook MUST be before express.json() — needs raw body for signature verification
  app.use('/api/paypal/webhook', express.raw({ type: 'application/json' }), paypalWebhookHandler)
  // ⚠️ Lemon Squeezy webhook MUST be before express.json() — needs raw body for HMAC verification
  app.use('/api/lemonsqueezy/webhook', express.raw({ type: 'application/json' }), lsWebhookHandler)
  // ⚠️ Dodo Payments webhook MUST be before express.json() — raw body for Standard Webhooks signature
  app.use('/api/dodo/webhook', express.raw({ type: 'application/json' }), dodoWebhookHandler)

  app.use(express.json())
  app.use("/uploads", express.static("uploads"))

  // The routers below are mounted BEFORE the global `/api/` limiter further
  // down, so their requests never reached it: login/signup/password-reset had
  // no rate limit at all (unlimited password guessing, and reset/verification
  // emails could be fired in bulk — burning the SMTP daily quota that real
  // welcome/payment emails depend on). req.clientIP isn't set yet at this
  // point, so resolve it here for the key.
  const authKey = (req) => { req.clientIP = req.clientIP || getClientIP(req); return rateLimitKey(req) }
  const authAttemptLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator: authKey, store: new SQLiteRateStore("auth-attempt"),
    message: { error: "Too many attempts. Please wait 15 minutes and try again." },
  })
  const authEmailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: authKey, store: new SQLiteRateStore("auth-email"),
    message: { error: "Too many requests. Please try again in an hour." },
  })
  app.use(["/api/auth/login", "/api/auth/google"], authAttemptLimiter)
  app.use(["/api/auth/signup", "/api/auth/forgot-password", "/api/auth/resend-verification"], authEmailLimiter)

  app.use('/api/auth', authRouter)
  app.use('/api/payments', paymentRouter)
  app.use('/api/paypal', paypalRouter)
  app.use('/api/lemonsqueezy', lsRouter)
  app.use('/api/dodo', dodoRouter)
  app.use('/api/my-files', myFilesRouter)

  // "Upload from phone" QR handoff. Mounted before the global /api/ limiter:
  // the PC long-polls for up to 15 min, which must not eat the 300/15 min quota.
  // It has its own per-route limiters inside.
  app.use('/api/share', require('./share')({ rateLimit, SQLiteRateStore, keyGenerator: authKey }))
  app.use('/api/handoff', require('./phoneHandoff').createHandoffRouter({ rateLimit, SQLiteRateStore, keyGenerator: authKey }))

  // SnapPDF Android app: exchange an active Play subscription (RevenueCat) for a Pro JWT.
  const appProLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
    keyGenerator: authKey, store: new SQLiteRateStore("app-pro"),
    message: { error: "Too many requests. Please try again later." },
  })
  app.use('/api/app', appProLimiter, express.json({ limit: '4kb' }), appProRouter)

  // Developer API: key management (JWT dashboard) + versioned public endpoints
  // (X-API-Key auth, metered per plan quota).
  app.use('/api/keys', asyncJobs.dashboard)
  app.use(['/api/keys/billing/orders', '/api/keys/billing/verify', '/api/keys/billing/subscription', '/api/keys/billing/invoice'], rateLimit({
    windowMs: 60000, max: 30, keyGenerator: authKey, store: new SQLiteRateStore('api-checkout'),
  }))
  const billing = require('./api/billing')
  const subscriptions = require('./api/subscriptions')
  subscriptions.register(billing.router)
  app.use('/api/keys/billing', billing.router)
  app.use('/api/teams', require('./api/teams'))
  app.use('/api/keys', apiKeysRouter)
  const { requireAuth } = require('./middleware/authMiddleware')
  app.use('/api/keys/playground/:keyId', requireAuth, (req, res, next) => {
    if (req.method !== 'POST') return res.sendStatus(405)
    if (!/^[1-9]\d{0,15}$/.test(req.params.keyId)) return res.sendStatus(400)
    res.set('Cache-Control', 'private, no-store')
    res.locals.playground = { userId: req.user.id, keyId: req.params.keyId }
    next()
  }, apiV1Router)
  app.use('/api/v1', apiV1Router)
  // Cached public snapshots stay accessible even when SQLite is unavailable.
  const { conversionQueue } = require('./middleware/conversionQueue')
  const startStatus = !workerOnly && await require('./api/status').register({
    app, db: { dbGet, dbAll, dbRun }, conversionQueue,
  })
// IP DETECTION MIDDLEWARE
// ============================================
function getClientIP(req) {
  // SECURITY: client-supplied headers (CF-Connecting-IP, X-Forwarded-For, …) were
  // trusted from anyone. A request sent straight to the origin (server IP, not
  // through Cloudflare) could set any IP per request and so bypass every
  // IP-based limit — admin-login brute-force protection, daily conversion quota,
  // rate limits. Only nginx on loopback is trusted: it validates CF-Connecting-IP
  // against Cloudflare's ranges (real_ip module) and passes the result as X-Real-IP.
  const peer = String(req.socket?.remoteAddress || '').replace(/^::ffff:(?=\d+\.)/i, '')
  const viaLocalProxy = peer === '127.0.0.1' || peer === '::1'
  let ip = (viaLocalProxy && req.headers['x-real-ip']) || peer || 'unknown'

  // Clean up IPv6 localhost
  if (ip === '::1' || ip === '::ffff:127.0.0.1') return '127.0.0.1'

  // Remove IPv6-mapped IPv4 prefix  e.g. ::ffff:1.2.3.4 → 1.2.3.4
  if (/^::ffff:\d+\./i.test(ip)) ip = ip.substring(7)

  ip = ip.trim()

  // Validate IPv4 — each octet must be 0-255
  const ipv4Regex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
  const match = ip.match(ipv4Regex)
  if (match) {
    const valid = [match[1], match[2], match[3], match[4]].every(n => parseInt(n) <= 255)
    if (!valid) return 'unknown'
  }

  return ip
}

// Attach client IP to every request
app.use((req, res, next) => {
  req.clientIP = getClientIP(req)
  next()
})

// Security headers. CSP disabled because the API serves cross-origin file downloads
// and a static admin HTML page; the rest of helmet's defaults are safe here.
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }))

// Global rate limiter for the API — blocks spam/abuse of the conversion endpoints
// without affecting normal usage. Keyed on the real client IP (set above).
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,                 // per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  // Admin dashboard calls are JWT-protected (login has its own limiter); don't let them eat the shared quota
  skip: (req) => {
    const u = req.originalUrl
    return (u.startsWith("/api/admin/") && !u.startsWith("/api/admin/login")) || u.startsWith("/api/blog/admin/")
  },
  store: new SQLiteRateStore("api"), // persist across restarts / instances
  message: { error: "Too many requests. Please slow down and try again in a few minutes." },
})
// A progress subscription must not spend a second conversion API request.
const { trackConversion, streamProgress } = require('./middleware/conversionProgress')
app.get('/api/tool-progress/:id', rateLimit({
  windowMs: 15 * 60 * 1000, max: 300, keyGenerator: rateLimitKey,
  standardHeaders: true, legacyHeaders: false,
}), streamProgress)
app.use("/api/", apiLimiter)
app.get('/api/developer-plans', billing.route(async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await subscriptions.catalog(subscriptions.currencyFor(req)))
}))
app.use('/api', trackConversion)
const guestDelete = require('./guestDelete').createGuestDelete(__dirname)
app.delete('/api/guest-file', guestDelete.handle)
const registerConversion = conversionQueue.register(app)
function conversionPost(route, ...steps) {
  const handler = steps.pop()
  return registerConversion(route, ...steps, require('./resultTiming').measure(guestDelete.wrap(route, handler)))
}

// Validate any :jobId route param once, globally — guards every download endpoint
// against path traversal and malformed IDs.
app.param("jobId", (req, res, next, jobId) => {
  if (!isSafeJobId(jobId)) {
    return res.status(400).json({ error: "Invalid job ID" })
  }
  next()
})

// Email capture — "notify me about new tools" opt-in on download pages.
// No email service wired up; just stores to email_subscribers for later use/export.
const subscribeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,                   // per IP per window - this is a low-value form, not a login
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  store: new SQLiteRateStore("subscribe"),
  message: { error: "Too many attempts. Please try again later." },
})
app.post("/api/subscribe", subscribeLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase()
    const sourcePage = String(req.body?.source || "").slice(0, 200)
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: "Invalid email address" })
    }
    await dbRun(
      "INSERT OR IGNORE INTO email_subscribers (email, source_page) VALUES (?, ?)",
      [email, sourcePage || null]
    )
    res.json({ success: true })
  } catch (error) {
    console.error("Subscribe error:", error.message)
    res.status(500).json({ error: "Something went wrong. Please try again." })
  }
})

  // Upload filenames end up inside shell commands (soffice / gs / qpdf / python,
  // all run through exec with "..." quoting) and in output paths derived from
  // file.originalname. Inside double quotes the shell still expands $(...),
  // backticks and \, and a " ends the argument — so an unsanitized name like
  // `a$(cmd).pdf` executed commands on the server. Normalise the name ONCE here,
  // at upload time, and write it back onto file.originalname so every route
  // (and every path built from it) only ever sees safe characters.
  // Also repairs multer's latin1 decoding of UTF-8 names ("Ã­" → "í"), which made
  // LibreOffice's output name differ from the one we looked for.
  function safeUploadName(name) {
    let n = String(name || '')
    try {
      const utf8 = Buffer.from(n, 'latin1').toString('utf8')
      if (!utf8.includes('�')) n = utf8
    } catch (_) {}
    n = path.basename(n.normalize('NFC'))
    const ext = path.extname(n).replace(/[^A-Za-z0-9.]/g, '').slice(0, 10)
    let base = n.slice(0, n.length - path.extname(n).length)
      .replace(/[^\p{L}\p{M}\p{N} _.()+,@-]/gu, '_')
      .replace(/_{2,}/g, '_')
      .replace(/^[\s.\-_]+|[\s.]+$/g, '')
      .slice(0, 120)
    // Cap by BYTES too: Linux allows 255 bytes per file name, and routes prepend
    // "<timestamp>-compressed-" etc. 120 Japanese characters = 360 bytes, which
    // failed with ENAMETOOLONG.
    while (Buffer.byteLength(base, 'utf8') > 150) base = Array.from(base).slice(0, -1).join('')
    if (!base) base = 'file'
    return base + ext
  }

  // Configure multer for file uploads
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = "./uploads"
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      cb(null, dir)
    },
    filename: (req, file, cb) => {
      file.originalname = safeUploadName(file.originalname)
      // Random part: files in uploads/ are served publicly by nginx, and "<ms>-<name>"
      // (also reused for pdf-to-jpg output names) could be guessed.
      cb(null, Date.now() + "-" + require("crypto").randomBytes(6).toString("hex") + "-" + file.originalname)
    },
  })

  const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 },
  })
  // Keep the input of FAILED conversions for 24 h (diagnosis) — see middleware/failedInputs.js
  const { keepInputsOnFailure, sweepFailedInputs } = require("./middleware/failedInputs")
  keepInputsOnFailure(upload)

  // Multer configuration for blog images
  const blogImageStorage = multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = "./uploads/blog"
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      cb(null, dir)
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9)
      file.originalname = safeUploadName(file.originalname)
      cb(null, uniqueSuffix + "-" + file.originalname)
    },
  })

  const blogImageUpload = multer({
    storage: blogImageStorage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: (req, file, cb) => {
      const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"]
      if (allowedTypes.includes(file.mimetype)) {
        cb(null, true)
      } else {
        cb(new Error("Invalid file type. Only JPEG, PNG, and WebP are allowed."))
      }
    },
  })
  // ============================================
  // HELPER FUNCTIONS
  // ============================================

  // Activity logging
  async function logActivity(data) {
    await logActivityToDB(data);
  }

  const fileValidation = require('./middleware/fileValidation')(logActivity)
  // Admin authentication middleware
  // Admin sessions are signed JWTs that expire (ADMIN_TOKEN_TTL). The old token
  // was base64("user:sha256(password)") — a static credential that never
  // expired, so a leaked copy (browser storage, logs) worked forever.
  // The signing key is derived from JWT_SECRET *and* the admin password, so
  // (a) user JWTs can never pass as admin tokens and (b) changing the admin
  // password instantly invalidates every issued admin token.
  const adminJwt = require("jsonwebtoken")
  const ADMIN_TOKEN_TTL = "12h"
  const ADMIN_TOKEN_AUD = "smallpdf-admin"
  const adminTokenKey = () =>
    crypto.createHmac("sha256", process.env.JWT_SECRET || "change-this-secret-in-production")
      .update("admin-token-v1:" + ADMIN_USERNAME + ":" + ADMIN_PASSWORD)
      .digest()

  function safeEqual(a, b) {
    const ha = crypto.createHash("sha256").update(String(a)).digest()
    const hb = crypto.createHash("sha256").update(String(b)).digest()
    return crypto.timingSafeEqual(ha, hb)
  }

  function adminAuth(req, res, next) {
    const token = req.headers.authorization?.replace("Bearer ", "")

    if (!token) {
      return res.status(401).json({ error: "No token provided" })
    }

    try {
      const claims = adminJwt.verify(token, adminTokenKey(), { audience: ADMIN_TOKEN_AUD })
      if (claims.role !== "admin") throw new Error("not an admin token")
      req.adminName = claims.sub
      next()
    } catch (error) {
      res.status(401).json({
        error: error.name === "TokenExpiredError" ? "Session expired - please log in again" : "Invalid token",
        code: "ADMIN_AUTH",
      })
    }
  }


  const shared = { app, logActivity }
  const limits = { rateLimit, rateLimitKey, SQLiteRateStore }
  require('./routes/admin')({
    ...shared, ...limits, adminAuth, safeEqual, ADMIN_USERNAME, ADMIN_PASSWORD,
    adminJwt, adminTokenKey, ADMIN_TOKEN_TTL, ADMIN_TOKEN_AUD,
    dbAll, dbGet, dbRun, getActivityLogsFromDB, getStatsFromDB,
  })
  require('./routes/health')({ app, conversionQueue })
  require('./routes/blog')({ ...shared, adminAuth, blogImageUpload, dbGet, dbRun, dbAll })
  require('./routes')({
    ...shared, conversionPost, upload, fileSizeLimiter, dailyConversionLimiter,
    fileValidation, virusScan, optionalAuth, recordUserFile, batchLimiter,
    safeUploadName, ocrCheckDaily, ocrIncrementDaily,
  }, limits)

  // Workers register the same handlers, but never listen on the public API
  // port or run billing reminders, file sweeps or maintenance schedules.
  if (workerOnly) {
    await conversionQueue.startWorker()
    return
  }
  setInterval(() => subscriptions.alerts().catch(err => console.error('[API alerts]', err.code)), 60000).unref()

  // ── Scheduled plan-expiry cleanup ────────────────────────────────────────
  // Runs every hour to downgrade users whose plan_expires_at has passed AND
  // whose Razorpay/Paddle renewal webhook failed to arrive (network issue,
  // server was down, misconfigured secret, etc.).
  // This is a safety net — normal renewals happen via webhooks.
  async function cleanupExpiredPlans() {
    try {
      const result = await dbRun(`
        UPDATE users
        SET plan = 'free', plan_expires_at = NULL
        WHERE plan != 'free'
          AND plan_expires_at IS NOT NULL
          AND julianday(plan_expires_at) <= julianday('now')
      `)
      if (result?.changes > 0) {
        console.log(`🧹 Expired plan cleanup: ${result.changes} user(s) downgraded to free`)
      }
    } catch (err) {
      console.error('Plan cleanup error:', err.message)
    }
  }

  startFileRetentionSweep()

  // Run once at startup (catches any plans that expired while server was down)
  cleanupExpiredPlans()
  // Then every hour
  setInterval(cleanupExpiredPlans, 60 * 60 * 1000)

  // ── Orphaned temp-file sweep ─────────────────────────────────────────────────
  // Per-request setTimeout cleanup is lost if the server restarts/crashes mid-job,
  // leaving files behind that slowly fill the disk. This sweeps the work dirs on a
  // schedule, deleting anything older than maxAge. uploads/blog is preserved.
  async function sweepOldFiles() {
    // The privacy policy promises deletion "within 1 hour": remove anything older than 55 min and
    // run every 5 min (below), so nothing outlives the hour. (The 2-hour cron is only a backstop.)
    const MAX_AGE = 55 * 60 * 1000
    const cutoff = Date.now() - MAX_AGE
    const dirs = ["uploads", "converted", "compressed", "downloads", "temp", "unlocked"]
    let removed = 0
    // "My Files" keeps paid users' outputs for 24h by pointing at the files in
    // these dirs — don't sweep anything an unexpired user_files row still uses
    // (myFiles.js deletes those itself when their own window ends).
    let keep = []
    try {
      const rows = await dbAll("SELECT stored_path FROM user_files WHERE expires_at > ?", [Date.now()])
      keep = rows.map((r) => path.resolve(r.stored_path))
    } catch (err) {
      // An unavailable DB must not turn the paid retention window into 55 minutes.
      console.error('[cleanup] Skipping temp sweep, cannot read retained files:', err.code)
      return
    }
    const isKept = (p) => { const abs = path.resolve(p); return keep.some((k) => k === abs || k.startsWith(abs + path.sep)) }
    for (const d of dirs) {
      const dirPath = path.join(__dirname, d)
      if (!fs.existsSync(dirPath)) continue
      let entries
      try { entries = fs.readdirSync(dirPath) } catch { continue }
      for (const entry of entries) {
        if (d === "uploads" && entry === "blog") continue // keep persistent blog images
        const entryPath = path.join(dirPath, entry)
        try {
          const stat = fs.statSync(entryPath)
          if (stat.mtimeMs < cutoff && !isKept(entryPath)) {
            fs.rmSync(entryPath, { recursive: true, force: true })
            removed++
          }
        } catch { /* file may already be gone - ignore */ }
      }
    }
    if (removed > 0) console.log(`🧹 Temp sweep: removed ${removed} expired item(s)`)
  }

  // Run once at startup (clears orphans from any previous crash), then every 5 min
  guestDelete.sweep()
  setInterval(guestDelete.sweep, 5 * 60 * 1000)
  sweepOldFiles()
  setInterval(sweepOldFiles, 5 * 60 * 1000)

  // Inputs of failed conversions: kept 24 h, then removed (startup + every 5 minutes)
  sweepFailedInputs()
  setInterval(sweepFailedInputs, 5 * 60 * 1000)

  // Prune expired rows from the persistent rate-limit table (startup + hourly)
  cleanupExpiredRateLimits()
  setInterval(cleanupExpiredRateLimits, 60 * 60 * 1000)

  // Prune activity_logs/ip_analytics rows older than 90 days (startup + daily)
  // so both tables — and the admin dashboard queries that scan them — don't
  // grow unbounded forever.
  cleanupOldAnalyticsData()
  setInterval(cleanupOldAnalyticsData, 24 * 60 * 60 * 1000)

  // Nudge users who started Razorpay checkout but never finished UPI auth
  // (startup + hourly — each user is only ever emailed once per subscription)
  sendAbandonedCheckoutReminders()
  setInterval(sendAbandonedCheckoutReminders, 60 * 60 * 1000)

  // Nurture still-free users 3-7 days after signup with what paid unlocks
  // (startup + every 6h — each user is only ever emailed once, ever)
  sendFreeUserNurtureReminders()
  setInterval(sendFreeUserNurtureReminders, 6 * 60 * 60 * 1000)

  // Upload errors from multer (e.g. a single file over the 100 MB hard cap that
  // even Pro has) reached Express's default handler → HTML "Internal Server
  // Error". Answer with JSON the tool pages understand.
  app.use((err, req, res, next) => {
    if (err && err.name === "MulterError") {
      const tooBig = err.code === "LIMIT_FILE_SIZE"
      return res.status(tooBig ? 413 : 400).json({
        error: tooBig ? "FILE_TOO_LARGE" : "UPLOAD_ERROR",
        limitMB: tooBig ? 100 : undefined,
        message: tooBig ? "Each file can be at most 100 MB." : err.message,
      })
    }
    return next(err)
  })

  // Start server
  // Loopback only: nginx proxies /api/ to localhost. Listening on all interfaces
  // let anyone reach the API directly on http://<server-ip>:<PORT>, bypassing
  // Cloudflare and nginx (rate limits, bot rules, TLS). BIND_HOST overrides.
  const BIND_HOST = process.env.BIND_HOST || "127.0.0.1"
  const server = app.listen(PORT, BIND_HOST, () => {
    startStatus(server)
    console.log(`✓ Server running on ${BIND_HOST}:${PORT}`)
    console.log(`✓ Health check: http://localhost:${PORT}/api/health`)
    console.log(`✓ Admin panel: Login at /api/admin/login`)
    console.log(`✓ Blog system: http://localhost:${PORT}/api/blog/posts`)
    console.log(`✓ Auth routes: /api/auth/signup | /api/auth/login`)
    // (The admin username/password used to be printed here — into pm2 log files.)
  })
}

startServer().catch(error => {
  console.error('Backend startup failed:', error.message)
  process.exit(1)
})
