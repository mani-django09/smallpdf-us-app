const path = require('path')
const fs = require('fs')

module.exports = function registerBlog({ dbGet, dbRun, dbAll, app, adminAuth, blogImageUpload, logActivity }) {
  // Generate slug from title
  function generateSlug(title) {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
  }

  // Manage blog tags
  async function manageTags(tags) {
    const tagIds = []

    for (const tagName of tags) {
      let tag = await dbGet('SELECT id FROM blog_tags WHERE name = ?', [tagName.toLowerCase()])

      if (!tag) {
        const result = await dbRun('INSERT INTO blog_tags (name) VALUES (?)', [tagName.toLowerCase()])
        tagIds.push(result.id)
      } else {
        tagIds.push(tag.id)
      }
    }

    return tagIds
  }

  // Get post with tags
  async function getPostWithTags(post) {
    const tags = await dbAll(`
      SELECT bt.name
      FROM blog_tags bt
      JOIN post_tags pt ON bt.id = pt.tag_id
      WHERE pt.post_id = ?
    `, [post.id])

    return {
      ...post,
      // Map snake_case DB fields → camelCase for frontend
      createdAt:    post.created_at    ?? post.createdAt    ?? null,
      updatedAt:    post.updated_at    ?? post.updatedAt    ?? null,
      featuredImage: post.featured_image ?? post.featuredImage ?? null,
      tags: tags.map(t => t.name),
    }
  }

  // BLOG ENDPOINTS (WITH DATABASE)

  // Create blog post
  app.post("/api/blog/create", adminAuth, blogImageUpload.single("featuredImage"), async (req, res) => {
    try {
      const { title, excerpt, content, author, category, tags, status } = req.body

      if (!title || !content) {
        return res.status(400).json({ error: "Title and content are required" })
      }

      const slug = generateSlug(title)

      const existingPost = await dbGet('SELECT id FROM blog_posts WHERE slug = ?', [slug])
      if (existingPost) {
        return res.status(400).json({ error: "A post with this title already exists" })
      }

      const result = await dbRun(`
        INSERT INTO blog_posts (title, slug, excerpt, content, featured_image, author, category, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        title,
        slug,
        excerpt || content.substring(0, 160) + "...",
        content,
        req.file ? `/uploads/blog/${req.file.filename}` : null,
        author || "Admin",
        category || "General",
        status || "published"
      ])

      const postId = result.id

      if (tags) {
        const tagArray = tags.split(",").map(t => t.trim()).filter(t => t)
        const tagIds = await manageTags(tagArray)

        for (const tagId of tagIds) {
          await dbRun('INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)', [postId, tagId])
        }
      }

      const newPost = await dbGet('SELECT * FROM blog_posts WHERE id = ?', [postId])
      const postWithTags = await getPostWithTags(newPost)

      await logActivity({
        type: "admin",
        action: "blog_post_created",
        metadata: {
          postId: postId,
          title: title,
          status: status || "published"
        },
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.json({
        success: true,
        message: "Blog post created successfully",
        post: postWithTags,
      })
    } catch (error) {
      console.error("Create blog post error:", error)

      await logActivity({
        type: "admin",
        action: "blog_post_create_failed",
        metadata: { error: error.message },
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })

  // Get all blog posts (public)
  app.get("/api/blog/posts", async (req, res) => {
    try {
      const { page = 1, category, tag } = req.query
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100)
      // Public endpoint: always published only. It used to take ?status= from
      // the query string, so ?status=draft exposed unpublished posts to anyone.
      // The admin panel lists drafts via /api/blog/admin/posts instead.
      const status = "published"

      let query = 'SELECT * FROM blog_posts WHERE status = ?'
      const params = [status]

      if (category) {
        query += ' AND category = ?'
        params.push(category)
      }

      if (tag) {
        query += ` AND id IN (
          SELECT pt.post_id FROM post_tags pt
          JOIN blog_tags bt ON pt.tag_id = bt.id
          WHERE bt.name = ?
        )`
        params.push(tag.toLowerCase())
      }

      query += ' ORDER BY created_at DESC'

      const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as total')
      const { total } = await dbGet(countQuery, params)

      query += ' LIMIT ? OFFSET ?'
      params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit))

      const posts = await dbAll(query, params)

      const postsWithTags = await Promise.all(posts.map(post => getPostWithTags(post)))

      const categories = await dbAll('SELECT DISTINCT category FROM blog_posts WHERE status = ?', [status])
      const allTags = await dbAll('SELECT name FROM blog_tags')

      res.json({
        success: true,
        posts: postsWithTags,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: total,
          totalPages: Math.ceil(total / limit),
        },
        categories: categories.map(c => c.category),
        tags: allTags.map(t => t.name),
      })
    } catch (error) {
      console.error("Get blog posts error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Get single blog post by slug (public)
  app.get("/api/blog/post/:slug", async (req, res) => {
    try {
      const { slug } = req.params

      // Drafts must not be readable by slug on the public site.
      const post = await dbGet("SELECT * FROM blog_posts WHERE slug = ? AND status = 'published'", [slug])

      if (!post) {
        return res.status(404).json({ error: "Blog post not found" })
      }

      await dbRun('UPDATE blog_posts SET views = views + 1 WHERE id = ?', [post.id])

      const postWithTags = await getPostWithTags(post)
      postWithTags.views += 1

      const relatedPosts = await dbAll(`
        SELECT * FROM blog_posts
        WHERE category = ? AND id != ? AND status = 'published'
        ORDER BY created_at DESC
        LIMIT 3
      `, [post.category, post.id])

      const relatedWithTags = await Promise.all(relatedPosts.map(p => getPostWithTags(p)))

      res.json({
        success: true,
        post: postWithTags,
        relatedPosts: relatedWithTags,
      })
    } catch (error) {
      console.error("Get blog post error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Update blog post
  app.put("/api/blog/update/:id", adminAuth, blogImageUpload.single("featuredImage"), async (req, res) => {
    try {
      const { id } = req.params
      const { title, excerpt, content, author, category, tags, status } = req.body

      const post = await dbGet('SELECT * FROM blog_posts WHERE id = ?', [id])

      if (!post) {
        return res.status(404).json({ error: "Blog post not found" })
      }

      const updates = []
      const params = []

      if (title) {
        const slug = generateSlug(title)
        updates.push('title = ?', 'slug = ?')
        params.push(title, slug)
      }
      if (excerpt) {
        updates.push('excerpt = ?')
        params.push(excerpt)
      }
      if (content) {
        updates.push('content = ?')
        params.push(content)
      }
      if (author) {
        updates.push('author = ?')
        params.push(author)
      }
      if (category) {
        updates.push('category = ?')
        params.push(category)
      }
      if (status) {
        updates.push('status = ?')
        params.push(status)
      }
      if (req.file) {
        updates.push('featured_image = ?')
        params.push(`/uploads/blog/${req.file.filename}`)
      }

      updates.push('updated_at = CURRENT_TIMESTAMP')
      params.push(id)

      if (updates.length > 0) {
        await dbRun(`UPDATE blog_posts SET ${updates.join(', ')} WHERE id = ?`, params)
      }

      if (tags) {
        await dbRun('DELETE FROM post_tags WHERE post_id = ?', [id])

        const tagArray = tags.split(",").map(t => t.trim()).filter(t => t)
        const tagIds = await manageTags(tagArray)

        for (const tagId of tagIds) {
          await dbRun('INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)', [id, tagId])
        }
      }

      const updatedPost = await dbGet('SELECT * FROM blog_posts WHERE id = ?', [id])
      const postWithTags = await getPostWithTags(updatedPost)

      await logActivity({
        type: "admin",
        action: "blog_post_updated",
        metadata: {
          postId: id,
          title: updatedPost.title
        },
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: "Blog post updated successfully",
        post: postWithTags,
      })
    } catch (error) {
      console.error("Update blog post error:", error)

      await logActivity({
        type: "admin",
        action: "blog_post_update_failed",
        metadata: { error: error.message },
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })

  // Delete blog post
  app.delete("/api/blog/delete/:id", adminAuth, async (req, res) => {
    try {
      const { id } = req.params

      const post = await dbGet('SELECT * FROM blog_posts WHERE id = ?', [id])

      if (!post) {
        return res.status(404).json({ error: "Blog post not found" })
      }

      if (post.featured_image) {
        const imagePath = path.join(__dirname, "..", post.featured_image)
        if (fs.existsSync(imagePath)) {
          fs.unlinkSync(imagePath)
        }
      }

      await dbRun('DELETE FROM blog_posts WHERE id = ?', [id])

      await logActivity({
        type: "admin",
        action: "blog_post_deleted",
        metadata: {
          postId: id,
          title: post.title
        },
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: "Blog post deleted successfully",
      })
    } catch (error) {
      console.error("Delete blog post error:", error)

      await logActivity({
        type: "admin",
        action: "blog_post_delete_failed",
        metadata: { error: error.message },
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })

  // Get all posts for admin (includes drafts)
  app.get("/api/blog/admin/posts", adminAuth, async (req, res) => {
    try {
      const { page = 1, limit = 20 } = req.query

      const { total } = await dbGet('SELECT COUNT(*) as total FROM blog_posts')

      const posts = await dbAll(`
        SELECT * FROM blog_posts
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `, [parseInt(limit), (parseInt(page) - 1) * parseInt(limit)])

      const postsWithTags = await Promise.all(posts.map(post => getPostWithTags(post)))

      res.json({
        success: true,
        posts: postsWithTags,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: total,
          totalPages: Math.ceil(total / limit),
        },
      })
    } catch (error) {
      console.error("Get admin blog posts error:", error)
      res.status(500).json({ error: error.message })
    }
  })

  // Search blog posts
  app.get("/api/blog/search", async (req, res) => {
    try {
      const { q } = req.query

      if (!q) {
        return res.status(400).json({ error: "Search query required" })
      }

      const searchTerm = `%${q}%`

      const results = await dbAll(`
        SELECT * FROM blog_posts
        WHERE status = 'published'
        AND (title LIKE ? OR excerpt LIKE ? OR content LIKE ?)
        ORDER BY created_at DESC
        LIMIT 50
      `, [searchTerm, searchTerm, searchTerm])

      const resultsWithTags = await Promise.all(results.map(post => getPostWithTags(post)))

      res.json({
        success: true,
        results: resultsWithTags,
        count: resultsWithTags.length,
      })
    } catch (error) {
      console.error("Search blog posts error:", error)
      res.status(500).json({ error: error.message })
    }
  })
}
