# AWS S3 Private Storage Setup Guide

All private healthcare, HR, billing, and laboratory files are routed through `src/services/storage/storage.service.ts` (`S3StorageProvider` in production):
- Employee documents, photos, ID cards
- Doctor documents, signatures, stamps
- Patient documents, consent documents, clinical attachments, prescriptions
- **Phase 22 Laboratory Report PDFs** (never exposed via permanent public URLs!)
- Invoices & payment receipts

## Required Bucket Controls
1. **Block all public access**: ON (all 4 settings enabled).
2. **Encryption**: SSE-S3 (AES-256) or SSE-KMS (CMK).
3. **Versioning**: Enabled (protects against accidental overwrite/delete).
4. **Object Ownership**: Bucket owner enforced (ACLs disabled).
5. **Lifecycle Rules**: Optional Intelligent-Tiering / Glacier transition only after retention policy review.
6. **Bucket Policy**: Deny non-HTTPS (`aws:SecureTransport: false`).
7. **Separate Public Assets**: Do NOT store public website images (`drrajeevclinic.com`) inside this private clinical bucket.

## EC2 IAM Policy (Least Privilege)
Grant `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:HeadObject`, `s3:ListBucket` scoped strictly to the private bucket ARN.
Leave `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` empty in `.env`.
