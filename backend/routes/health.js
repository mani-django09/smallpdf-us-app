module.exports = function registerHealth({ app, conversionQueue }) {
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", message: "API is running", conversions: conversionQueue.stats() })
  })
}
