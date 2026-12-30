# Frontend Prompt 29 — Autism Awareness Website Integration (`autismawareness.in`)

## Objective
Integrate **only** dynamic **Blogs** and **Gallery** into the existing `autismawareness.in` frontend. Preserve all existing UI, branding, fonts, logos, static pages, and responsive layouts. **Do not** build Events, E-Commerce, LMS, or page builders on this website.

## APIs
- `GET /api/v1/public/websites/DRW-AUTISM/blogs?page=&limit=&category=&tag=&search=`
- `GET /api/v1/public/websites/DRW-AUTISM/featured-blogs`
- `GET /api/v1/public/websites/DRW-AUTISM/blog-categories`
- `GET /api/v1/public/websites/DRW-AUTISM/blogs/:slug`
- `GET /api/v1/public/websites/DRW-AUTISM/gallery?category=`
- `GET /api/v1/public/websites/DRW-AUTISM/gallery/:slug`

Render sanitized rich text safely, show SEO meta tags (`seoTitle`, `metaDescription`, `ogTitle`, `ogDescription`, `ogImage`, `canonicalUrl`), and handle loading/empty/404 states cleanly.
