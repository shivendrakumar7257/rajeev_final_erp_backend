# AWS S3 Private Storage Configuration Guide

> **Status:** Prepared configuration blueprint only. No live S3 bucket has been created or tested in this session.

## 1. Bucket Security Baseline
- **Bucket Access:** **Block ALL public access** (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` = `true`).
- **Encryption:** Default SSE-KMS (recommended) or SSE-S3 (`AES256`).
- **Versioning:** Enabled (protects against accidental overwrites/deletes of immutable HR/payroll/statutory PDFs).
- **TLS Enforcement:** Bucket policy denying non-HTTPS (`aws:SecureTransport == false`) requests.
- **Object Ownership:** `BucketOwnerEnforced` (ACLs disabled).
- **Lifecycle Policy:** Archive oldPayslips/exports/logs to Glacier Instant Retrieval or Deep Archive only according to legal retention policy; align attendance selfie/GPS object expiration with `ATTENDANCE_EVIDENCE_RETENTION_DAYS`.

## 2. IAM Policy (EC2 Instance Profile — Placeholder Values)
Leave `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` blank in production so the AWS SDK v3 automatically uses the EC2 IAM role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "RajeevErpPrivateBucketAccess",
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::REPLACE_WITH_PRIVATE_BUCKET_NAME",
        "arn:aws:s3:::REPLACE_WITH_PRIVATE_BUCKET_NAME/*"
      ]
    }
  ]
}
```

## 3. Application Behaviour
- In production (`NODE_ENV=production`), `src/config/env.ts` **requires** `STORAGE_PROVIDER=s3` and a non-empty `AWS_S3_BUCKET`.
- All uploaded assets — branch images, employee documents, encrypted identity docs, candidate resumes, offer letters, confirmation/growth letters, training certificates, grievance attachments, exit letters, payslips, and reports — are stored privately under scoped object keys.
- Downloads are served strictly through authenticated/authorized backend routes (never raw public URLs) or short-lived presigned URLs (`AWS_SIGNED_URL_EXPIRES_IN=300`).
- **Malware Scanning:** Current repository upload validation performs MIME/extension/magic-byte validation (`file-type`, `sharp`), size limits, and safe sanitization — it does **not** currently integrate an active antivirus/ClamAV scanner. For production internet-facing career resume uploads (`/api/v1/public/careers/jobs/:id/apply`), enable S3 quarantine + AWS GuardDuty Malware Protection for S3 or ClamAV worker scanning before HR download.
