# Frontend Prompt 28 — Autoimmune Disorder Website Integration (`autoimmunedisorder.com`)

## Objective
Integrate **only** dynamic **Blogs** and **Gallery** into the existing `autoimmunedisorder.com` frontend. Preserve all existing UI, branding, fonts, logos, static pages, and responsive layouts. **Do not** build Events, E-Commerce, LMS, or page builders on this website.

## APIs
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/blogs?page=&limit=&category=&tag=&search=`
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/featured-blogs`
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/blog-categories`
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/blogs/:slug`
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/gallery?category=`
- `GET /api/v1/public/websites/DRW-AUTOIMMUNE/gallery/:slug`

Render sanitized rich text safely, show SEO meta tags (`seoTitle`, `metaDescription`, `ogTitle`, `ogDescription`, `ogImage`, `canonicalUrl`), and handle loading/empty/404 states cleanly.
