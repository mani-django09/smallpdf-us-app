// The document and output stay on the device. Only count a completed export.
module.exports = function registerLocalPdfUsage({ app, dailyConversionLimiter }) {
  app.post('/api/local-pdf-usage', (req, res, next) => {
    if (!req.is('application/json') || !['sign-pdf', 'add-watermark-pdf'].includes(req.body?.tool)) {
      return res.status(400).json({ error: 'INVALID_LOCAL_TOOL' })
    }
    next()
  }, dailyConversionLimiter(), (_req, res) => res.sendStatus(204))
}
