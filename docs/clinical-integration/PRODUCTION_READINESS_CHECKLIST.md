# Production Readiness Checklist (Phases 18–21)

- [x] Strictly additive database migrations verified on isolated PostgreSQL test DB
- [x] Database-level CHECK constraints (non-negative counters, monetary amounts, refund separation of duties `approved_by <> requested_by`)
- [x] Zero destructive operations on dev or prod databases
- [x] Official Razorpay Node.js SDK (`v2.9.9`) with raw-body webhook verification and idempotent event deduplication
- [x] Backend-authoritative fee calculation (never trusts frontend amounts)
- [x] Late payment after slot expiry preserves payment and routes booking to `REQUIRES_REVIEW`
- [x] Atomic daily token sequencing & `FOR UPDATE SKIP LOCKED` queue calling
- [x] Privacy-safe public waiting display & token slips (no diagnosis or clinical notes)
- [x] Default-deny permissions across Reception, Appointment, Billing, and Communication modules
- [x] Authenticated Socket.IO handshake verifying active non-revoked `AuthSession`
- [x] Safe allowlisted template rendering with HTML escaping and English/Hindi templates
- [x] Disabled external providers by default (`RAZORPAY_ENABLED=false`, `WHATSAPP_ENABLED=false`, `SMS_ENABLED=false`, `PUBLIC_BOOKING_ENABLED=false`)
- [ ] **Pending before go-live**: Configure live Razorpay credentials & verify sandbox webhook round-trip
- [ ] **Pending before go-live**: Configure Meta WhatsApp Business Cloud API credentials & approve templates in Meta Manager
- [ ] **Pending before go-live**: Configure live SMTP credentials & SMS provider adapter
- [ ] **Pending before go-live**: Apply pending Phase 16–21 migrations to development/production DB via authorized deployment step
- [ ] **Pending before go-live**: Add Redis Socket.IO adapter if deploying >1 backend instance horizontally
