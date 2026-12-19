module.exports = function registerAdmin({
  rateLimit, rateLimitKey, SQLiteRateStore, app, safeEqual, ADMIN_USERNAME, ADMIN_PASSWORD,
  adminJwt, adminTokenKey, ADMIN_TOKEN_TTL, ADMIN_TOKEN_AUD, logActivity, adminAuth, dbAll,
  getActivityLogsFromDB, getStatsFromDB, dbRun, dbGet,
}) {
  // ============================================
  // ADMIN PANEL ROUTES
  // ============================================

  // Strict limiter for the admin login — slows brute-force attempts on credentials.
  const adminLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: rateLimitKey,
    store: new SQLiteRateStore("admin-login"), // persist across restarts / instances
    message: { error: "Too many login attempts. Try again in 15 minutes." },
  })

  // Admin login
  app.post("/api/admin/login", adminLoginLimiter, async (req, res) => {
    const { username, password } = req.body

    // Compare both fields in constant time (and always both) so response
    // timing doesn't reveal how much of the username/password matched.
    const userOk = safeEqual(username || "", ADMIN_USERNAME)
    const passOk = safeEqual(password || "", ADMIN_PASSWORD) && ADMIN_PASSWORD.length >= 8 && !!ADMIN_USERNAME
    if (userOk && passOk) {
      const token = adminJwt.sign({ role: "admin", sub: username }, adminTokenKey(), {
        expiresIn: ADMIN_TOKEN_TTL,
        audience: ADMIN_TOKEN_AUD,
      })

      await logActivity({
        type: "admin",
        action: "login",
        metadata: { username: username },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.json({
        success: true,
        token: token,
        username: username,
      })
    } else {
      await logActivity({
        type: "admin",
        action: "login_failed",
        metadata: { username: username },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "failed",
      })

      res.status(401).json({ error: "Invalid credentials" })
    }
  })

  require("../admin/dashboardRoutes")(app, adminAuth)
  app.use('/api/admin/dash/developer', adminAuth, require('../admin/developerApi'))
  { const vt = require("../admin/visitTracking"); vt.registerVisitBeacon(app); vt.registerSourceRoutes(app, adminAuth) }
  { const ft = require("../admin/funnelTracking"); ft.registerFunnelBeacon(app); ft.registerFunnelRoutes(app, adminAuth) }
  require("../rewardedBonus").registerRewardedRoutes(app)   // daily-limit popup: watch an ad, +1 conversion

  app.get("/api/admin/ip/:ipAddress", adminAuth, async (req, res) => {
    try {
      const { ipAddress } = req.params

      const { getIPDetails } = require('../database')
      const details = await getIPDetails(ipAddress)

      if (!details) {
        return res.status(404).json({ error: "IP not found" })
      }

      await logActivity({
        type: "admin",
        action: "view_ip_details",
        metadata: { ipAddress: ipAddress },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.json(details)
    } catch (error) {
      console.error("Get IP details error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Block/Unblock IP address
  app.post("/api/admin/ip/:ipAddress/block", adminAuth, async (req, res) => {
    try {
      const { ipAddress } = req.params
      const { blocked } = req.body

      const { toggleIPBlock } = require('../database')
      const success = await toggleIPBlock(ipAddress, blocked)

      if (!success) {
        return res.status(500).json({ error: "Failed to update IP status" })
      }

      await logActivity({
        type: "admin",
        action: blocked ? "ip_blocked" : "ip_unblocked",
        metadata: { ipAddress: ipAddress },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.json({
        success: true,
        message: `IP ${blocked ? 'blocked' : 'unblocked'} successfully`,
        ipAddress: ipAddress,
        blocked: blocked,
      })
    } catch (error) {
      console.error("Toggle IP block error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get analytics for specific time range
  app.get("/api/admin/analytics/range", adminAuth, async (req, res) => {
    try {
      const { startDate, endDate, groupBy } = req.query

      const { dbAll } = require('../database')

      let query = `
        SELECT
          ${groupBy === 'hour' ? "strftime('%Y-%m-%d %H:00', created_at, '+330 minutes')" : "DATE(created_at, '+330 minutes')"} as period,
          COUNT(*) as total,
          SUM(CASE WHEN type = 'conversion' THEN 1 ELSE 0 END) as conversions,
          SUM(CASE WHEN type = 'download' THEN 1 ELSE 0 END) as downloads,
          SUM(CASE WHEN type = 'upload' THEN 1 ELSE 0 END) as uploads,
          SUM(CASE WHEN status IN ('error', 'failed') THEN 1 ELSE 0 END) as errors,
          COUNT(DISTINCT ip_address) as unique_ips
        FROM activity_logs
        WHERE 1=1
      `

      const params = []

      if (startDate) {
        query += ' AND created_at >= ?'
        params.push(startDate)
      }

      if (endDate) {
        query += ' AND created_at <= ?'
        params.push(endDate)
      }

      query += ' GROUP BY period ORDER BY period DESC'

      const analytics = await dbAll(query, params)

      res.json({
        success: true,
        analytics: analytics,
        startDate: startDate,
        endDate: endDate,
        groupBy: groupBy || 'day',
      })
    } catch (error) {
      console.error("Get analytics range error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get tool-specific statistics
  app.get("/api/admin/tools/:toolName/stats", adminAuth, async (req, res) => {
    try {
      const { toolName } = req.params

      const { dbGet, dbAll } = require('../database')

      // Total usage
      const totalUsage = await dbGet(
        'SELECT COUNT(*) as count FROM activity_logs WHERE tool = ?',
        [toolName]
      )

      // Success rate
      const successCount = await dbGet(
        "SELECT COUNT(*) as count FROM activity_logs WHERE tool = ? AND status = 'success'",
        [toolName]
      )

      // Average processing time
      const avgTime = await dbGet(
        'SELECT AVG(processing_time) as avg FROM activity_logs WHERE tool = ? AND processing_time IS NOT NULL',
        [toolName]
      )

      // Daily usage (last 30 days)
      const dailyUsage = await dbAll(`
        SELECT
          DATE(created_at, '+330 minutes') as date,
          COUNT(*) as count
        FROM activity_logs
        WHERE tool = ?
        AND created_at > datetime('now', '-30 days')
        GROUP BY DATE(created_at, '+330 minutes')
        ORDER BY date DESC
      `, [toolName])

      // Top errors
      const topErrors = await dbAll(`
        SELECT
          error_message,
          COUNT(*) as count
        FROM activity_logs
        WHERE tool = ?
        AND status IN ('error', 'failed')
        AND error_message IS NOT NULL
        GROUP BY error_message
        ORDER BY count DESC
        LIMIT 5
      `, [toolName])

      const successRate = totalUsage.count > 0
        ? ((successCount.count / totalUsage.count) * 100).toFixed(2)
        : 0

      res.json({
        success: true,
        tool: toolName,
        stats: {
          totalUsage: totalUsage.count,
          successCount: successCount.count,
          successRate: successRate,
          avgProcessingTime: avgTime.avg || 0,
          dailyUsage: dailyUsage,
          topErrors: topErrors,
        },
      })
    } catch (error) {
      console.error("Get tool stats error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Export activity logs to CSV
  app.get("/api/admin/export/logs", adminAuth, async (req, res) => {
    try {
      const { startDate, endDate, type } = req.query

      const { dbAll } = require('../database')

      let query = 'SELECT * FROM activity_logs WHERE 1=1'
      const params = []

      if (startDate) {
        query += ' AND created_at >= ?'
        params.push(startDate)
      }

      if (endDate) {
        query += ' AND created_at <= ?'
        params.push(endDate)
      }

      if (type) {
        query += ' AND type = ?'
        params.push(type)
      }

      query += ' ORDER BY created_at DESC'

      const logs = await dbAll(query, params)

      // Convert to CSV
      const headers = [
        'ID', 'Type', 'Action', 'Tool', 'Filename', 'IP Address',
        'Browser', 'OS', 'Device', 'Status', 'Created At'
      ]

      let csv = headers.join(',') + '\n'

      logs.forEach(log => {
        const row = [
          log.id,
          log.type,
          log.action,
          log.tool || '',
          log.filename || '',
          log.ip_address || '',
          log.browser || '',
          log.os || '',
          log.device || '',
          log.status,
          log.created_at,
        ]
        csv += row.map(field => `"${String(field).replace(/"/g, '""')}"`).join(',') + '\n'
      })

      await logActivity({
        type: "admin",
        action: "export_logs",
        metadata: {
          recordCount: logs.length,
          startDate: startDate,
          endDate: endDate,
        },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.setHeader('Content-Type', 'text/csv')
      res.setHeader('Content-Disposition', `attachment; filename="activity_logs_${Date.now()}.csv"`)
      res.send(csv)
    } catch (error) {
      console.error("Export logs error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // List / export email subscribers captured via the download-page opt-in
  app.get("/api/admin/subscribers", adminAuth, async (req, res) => {
    try {
      const subscribers = await dbAll("SELECT * FROM email_subscribers ORDER BY created_at DESC")
      res.json({ subscribers, total: subscribers.length })
    } catch (error) {
      console.error("List subscribers error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  app.get("/api/admin/subscribers/export", adminAuth, async (req, res) => {
    try {
      const subscribers = await dbAll("SELECT * FROM email_subscribers ORDER BY created_at DESC")

      let csv = "ID,Email,Source Page,Created At\n"
      subscribers.forEach((s) => {
        const row = [s.id, s.email, s.source_page || "", s.created_at]
        csv += row.map((field) => `"${String(field).replace(/"/g, '""')}"`).join(",") + "\n"
      })

      res.setHeader("Content-Type", "text/csv")
      res.setHeader("Content-Disposition", `attachment; filename="email_subscribers_${Date.now()}.csv"`)
      res.send(csv)
    } catch (error) {
      console.error("Export subscribers error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get real-time dashboard metrics (for live updates)
  app.get("/api/admin/realtime", adminAuth, async (req, res) => {
    try {
      const { dbGet, dbAll } = require('../database')

      // Get activity in last 5 minutes
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()

      const recentActivity = await dbAll(`
        SELECT type, COUNT(*) as count
        FROM activity_logs
        WHERE created_at > ?
        GROUP BY type
      `, [fiveMinutesAgo])

      // Active users (unique IPs in last 5 minutes)
      const activeUsers = await dbGet(`
        SELECT COUNT(DISTINCT ip_address) as count
        FROM activity_logs
        WHERE created_at > ?
      `, [fiveMinutesAgo])

      // Recent errors
      const recentErrors = await dbGet(`
        SELECT COUNT(*) as count
        FROM activity_logs
        WHERE created_at > ?
        AND status IN ('error', 'failed')
      `, [fiveMinutesAgo])

      res.json({
        success: true,
        timestamp: new Date().toISOString(),
        metrics: {
          recentActivity: recentActivity.reduce((acc, item) => {
            acc[item.type] = item.count
            return acc
          }, {}),
          activeUsers: activeUsers.count,
          recentErrors: recentErrors.count,
        },
      })
    } catch (error) {
      console.error("Get realtime metrics error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get browser/OS/device breakdown
  app.get("/api/admin/analytics/platforms", adminAuth, async (req, res) => {
    try {
      const { timeRange } = req.query // '24h', '7d', '30d', 'all'

      const { dbAll } = require('../database')

      let timeFilter = ''

      switch (timeRange) {
        case '24h':
          timeFilter = "AND created_at > datetime('now', '-1 day')"
          break
        case '7d':
          timeFilter = "AND created_at > datetime('now', '-7 days')"
          break
        case '30d':
          timeFilter = "AND created_at > datetime('now', '-30 days')"
          break
        default:
          timeFilter = ''
      }

      // Browser breakdown
      const browsers = await dbAll(`
        SELECT browser, COUNT(*) as count
        FROM activity_logs
        WHERE browser IS NOT NULL ${timeFilter}
        GROUP BY browser
        ORDER BY count DESC
      `)

      // OS breakdown
      const os = await dbAll(`
        SELECT os, COUNT(*) as count
        FROM activity_logs
        WHERE os IS NOT NULL ${timeFilter}
        GROUP BY os
        ORDER BY count DESC
      `)

      // Device breakdown
      const devices = await dbAll(`
        SELECT device, COUNT(*) as count
        FROM activity_logs
        WHERE device IS NOT NULL ${timeFilter}
        GROUP BY device
        ORDER BY count DESC
      `)

      res.json({
        success: true,
        timeRange: timeRange || 'all',
        platforms: {
          browsers: browsers,
          os: os,
          devices: devices,
        },
      })
    } catch (error) {
      console.error("Get platform analytics error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get geographic distribution (if you have country data)
  app.get("/api/admin/analytics/geography", adminAuth, async (req, res) => {
    try {
      const { dbAll } = require('../database')

      const countries = await dbAll(`
        SELECT
          country,
          COUNT(DISTINCT ip_address) as unique_ips,
          COUNT(*) as total_requests
        FROM ip_analytics
        WHERE country IS NOT NULL
        GROUP BY country
        ORDER BY total_requests DESC
        LIMIT 20
      `)

      const cities = await dbAll(`
        SELECT
          city,
          country,
          COUNT(DISTINCT ip_address) as unique_ips,
          COUNT(*) as total_requests
        FROM ip_analytics
        WHERE city IS NOT NULL
        GROUP BY city, country
        ORDER BY total_requests DESC
        LIMIT 20
      `)

      res.json({
        success: true,
        geography: {
          countries: countries,
          cities: cities,
        },
      })
    } catch (error) {
      console.error("Get geography analytics error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get activity logs
  app.get("/api/admin/activity", adminAuth, async (req, res) => {
    try {
      const { page = 1, limit = 50, type, action, status } = req.query

      const result = await getActivityLogsFromDB({
        page,
        limit,
        type,
        action,
        status
      })
      try { await require('../admin/visitTracking').attachSources(result.logs) } catch (_) {}   // traffic source per row

      const stats = {
        total: result.total,
        filtered: result.total,
        byType: {},
        byStatus: {},
        last24Hours: 0,
      }

      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

      result.logs.forEach(log => {
        stats.byType[log.type] = (stats.byType[log.type] || 0) + 1

        if (log.status) {
          stats.byStatus[log.status] = (stats.byStatus[log.status] || 0) + 1
        }

        if (log.created_at > twentyFourHoursAgo) {
          stats.last24Hours++
        }
      })

      res.json({
        logs: result.logs,
        pagination: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
        },
        stats: stats,
      })
    } catch (error) {
      console.error("Get activity logs error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get dashboard statistics
  app.get("/api/admin/stats", adminAuth, async (req, res) => {
    try {
      const stats = await getStatsFromDB()

      const recentLogs = await getActivityLogsFromDB({ page: 1, limit: 10 })
      stats.recentActivity = recentLogs.logs

      res.json(stats)
    } catch (error) {
      console.error("Get stats error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Clear old logs
  app.post("/api/admin/clear-logs", adminAuth, async (req, res) => {
    try {
      const { olderThan } = req.body

      if (!olderThan) {
        return res.status(400).json({ error: "olderThan parameter required" })
      }

      const cutoffDate = new Date(Date.now() - olderThan * 24 * 60 * 60 * 1000).toISOString()

      const result = await dbRun('DELETE FROM activity_logs WHERE created_at < ?', [cutoffDate])

      await logActivity({
        type: "admin",
        action: "clear_logs",
        metadata: {
          logsRemoved: result.changes,
          olderThan: olderThan
        },
        status: "success",
      })

      res.json({
        success: true,
        message: `Removed ${result.changes} log entries`,
        removed: result.changes,
      })
    } catch (error) {
      console.error("Clear logs error:", error)
      res.status(500).json({ error: error.message })
    }
  })
  // ============================================
  // USER MANAGEMENT ADMIN ROUTES
  // ============================================

  // Get user statistics summary
  app.get("/api/admin/users/stats", adminAuth, async (req, res) => {
    try {
      // effective_plan: if plan_expires_at is set and in the past, treat as 'free'
      const stats = await dbGet(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN
            plan = 'free' OR (plan != 'free' AND plan_expires_at IS NOT NULL AND plan_expires_at < datetime('now'))
          THEN 1 ELSE 0 END) as free_users,
          SUM(CASE WHEN plan = 'starter' AND (plan_expires_at IS NULL OR plan_expires_at >= datetime('now')) THEN 1 ELSE 0 END) as starter_users,
          SUM(CASE WHEN plan = 'pro'     AND (plan_expires_at IS NULL OR plan_expires_at >= datetime('now')) THEN 1 ELSE 0 END) as pro_users,
          SUM(CASE WHEN plan = 'agency'  AND (plan_expires_at IS NULL OR plan_expires_at >= datetime('now')) THEN 1 ELSE 0 END) as agency_users,
          SUM(CASE WHEN plan != 'free'   AND (plan_expires_at IS NULL OR plan_expires_at >= datetime('now')) THEN 1 ELSE 0 END) as paid_users,
          SUM(CASE WHEN email_verified = 1 THEN 1 ELSE 0 END) as verified_users,
          SUM(CASE WHEN is_banned = 1 THEN 1 ELSE 0 END) as banned_users,
          SUM(CASE WHEN date(created_at, '+330 minutes') = date('now', '+330 minutes') THEN 1 ELSE 0 END) as new_today, -- today = IST day
          SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) as new_this_week,
          SUM(CASE WHEN created_at >= datetime('now', '-30 days') THEN 1 ELSE 0 END) as new_this_month
        FROM users
      `)
      res.json(stats)
    } catch (err) {
      console.error("User stats error:", err)
      res.status(500).json({ error: err.message })
    }
  })

  // List users with pagination, search, filter
  app.get("/api/admin/users", adminAuth, async (req, res) => {
    try {
      const { page = 1, limit = 20, search = '', plan = '', verified = '' } = req.query
      const offset = (parseInt(page) - 1) * parseInt(limit)

      const where = []
      const params = []

      if (search) {
        where.push('(name LIKE ? OR email LIKE ?)')
        params.push(`%${search}%`, `%${search}%`)
      }
      if (plan) {
        where.push('plan = ?')
        params.push(plan)
      }
      if (verified !== '') {
        where.push('email_verified = ?')
        params.push(verified === 'true' ? 1 : 0)
      }

      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : ''

      const total = await dbGet(
        `SELECT COUNT(*) as count FROM users ${whereClause}`,
        params
      )
      const users = await dbAll(
        `SELECT id, name, email, plan, plan_expires_at, email_verified, is_banned, ban_reason,
                created_at, last_login_at,
                (google_id IS NOT NULL) as is_google,
                CASE
                  WHEN plan = 'free' THEN 'free'
                  WHEN plan_expires_at IS NOT NULL AND plan_expires_at < datetime('now') THEN 'expired'
                  ELSE plan
                END as effective_plan
         FROM users ${whereClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, parseInt(limit), offset]
      )

      res.json({
        users,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: total.count,
          totalPages: Math.ceil(total.count / parseInt(limit)),
        },
      })
    } catch (err) {
      console.error("List users error:", err)
      res.status(500).json({ error: err.message })
    }
  })

  // Ban / unban a user
  app.put("/api/admin/users/:id/ban", adminAuth, async (req, res) => {
    try {
      const { id } = req.params
      const { banned, reason } = req.body
      await dbRun(
        'UPDATE users SET is_banned = ?, ban_reason = ? WHERE id = ?',
        [banned ? 1 : 0, banned ? (reason || 'Banned by admin') : null, id]
      )
      res.json({ success: true })
    } catch (err) {
      console.error("Ban user error:", err)
      res.status(500).json({ error: err.message })
    }
  })

  // Change a user's plan manually
  app.put("/api/admin/users/:id/plan", adminAuth, async (req, res) => {
    try {
      const { id } = req.params
      const { plan } = req.body
      const validPlans = ['free', 'starter', 'pro', 'agency']
      if (!validPlans.includes(plan)) {
        return res.status(400).json({ error: 'Invalid plan' })
      }
      // When admin sets a plan:
      // - free → clear expiry + subscription IDs
      // - paid → set expiry 1 year from now + clear subscription IDs (admin override, not billing-tied)
      const expiresAt = plan === 'free'
        ? null
        : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
      await dbRun(
        `UPDATE users SET plan = ?, plan_expires_at = ?,
         razorpay_subscription_id = NULL, paypal_subscription_id = NULL,
         paypal_customer_id = NULL WHERE id = ?`,
        [plan, expiresAt, id]
      )
      console.log(`👑 Admin plan change: userId=${id} → ${plan} expires=${expiresAt || 'never'}`)
      res.json({ success: true, plan, expiresAt })
    } catch (err) {
      console.error("Change plan error:", err)
      res.status(500).json({ error: err.message })
    }
  })
}
