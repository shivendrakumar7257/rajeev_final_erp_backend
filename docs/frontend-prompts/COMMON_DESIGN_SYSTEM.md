# Common Design System — Dr. Rajeev's Abhi Healthcare ERP

- **Palette**: Primary Clinical Teal `#0F766E`, Accent Emerald `#10B981`, Surface `#F8FAFC`, Card `#FFFFFF`, Border `#E2E8F0`, Danger `#DC2626`, Warning `#D97706`, Info `#0284C7`.
- **Typography**: Inter (UI), JetBrains Mono (codes: `UHID`, `LAB-2026-000001`, `LREP-2026-000001`, `APT-2026-000001`, `EMP-0001`).
- **Layout**: Fixed 256px collapsible sidebar, 64px top bar (branch switcher, notifications bell, workspace switcher, profile menu), responsive mobile drawer.
- **Standard States**: Skeleton loaders, empty state illustrations, inline Zod errors, toast feedback (`requestId` shown on 5xx errors).
- **File Downloads**: Always fetch PDF/CSV/XLSX with `responseType: 'blob'` + Authorization header; never construct permanent public URLs for private clinical reports.
- **Money Display**: Backend returns exact decimal strings (`"1000.00"`); format as `₹ 1,000.00` — never compute authoritative totals on frontend.
