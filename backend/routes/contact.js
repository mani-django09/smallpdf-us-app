module.exports = function registerContact({ rateLimit, rateLimitKey, SQLiteRateStore, app, logActivity }) {
  const nodemailer = require("nodemailer")

  // Every submission sends an email — cap it so the form can't be used to burn
  // the SMTP quota or flood the inbox.
  const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
    keyGenerator: rateLimitKey, store: new SQLiteRateStore("contact"),
    message: { error: "Too many messages. Please try again in an hour." },
  })
  app.post("/api/contact", contactLimiter, async (req, res) => {
    try {
      const { name, email, subject, message } = req.body

      // Basic validation
      if (!name || !email || !subject || !message) {
        return res.status(400).json({ error: "All fields are required" })
      }

      // Email format check
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(email)) {
        return res.status(400).json({ error: "Invalid email address" })
      }

      // Log the contact form submission
      await logActivity({
        type: "contact",
        action: "contact_form_submitted",
        metadata: { name, email, subject },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })


      const transporter = nodemailer.createTransport({
         host: process.env.SMTP_HOST || "smtp.gmail.com",
       port: process.env.SMTP_PORT || 587,
         secure: false,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
       })

       await transporter.sendMail({
         from: `"SmallPDF Contact" <${process.env.SMTP_USER}>`,
         to: process.env.CONTACT_EMAIL || process.env.SMTP_USER,
         replyTo: email,
        subject: `[Contact] ${subject} - from ${name}`,
         text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
         html: `
         <h2>New Contact Message</h2>
         <p><strong>Name:</strong> ${name}</p>
         <p><strong>Email:</strong> <a href="mailto:${email}">${email}</a></p>
         <p><strong>Subject:</strong> ${subject}</p>
         <hr/>
         <p>${message.replace(/\n/g, "<br/>")}</p>
       `,
       })

      console.log(`📧 Contact form: ${name} <${email}> - "${subject}"`)

      return res.status(200).json({
        success: true,
        message: "Message received. We'll get back to you within 24 hours.",
      })
    } catch (error) {
      console.error("Contact form error:", error)

      await logActivity({
        type: "contact",
        action: "contact_form_failed",
        metadata: { error: error.message },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "error",
      })

      return res.status(500).json({ error: "Failed to send message. Please try again." })
    }
  })
}
