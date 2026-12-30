-- CreateEnum
CREATE TYPE "WebsiteType" AS ENUM ('CLINIC', 'MEDICINE_STORE', 'WELLNESS_ACADEMY', 'AWARENESS');

-- CreateEnum
CREATE TYPE "WebsiteStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "WebsiteFeature" AS ENUM ('BLOG', 'EVENT', 'GALLERY', 'EXISTING_CLINIC_BOOKING', 'EXISTING_PATIENT_PORTAL', 'PRODUCT', 'CATEGORY', 'INVENTORY', 'CUSTOMER', 'CART', 'WISHLIST', 'CHECKOUT', 'ORDER', 'PAYMENT', 'SHIPMENT', 'REFUND', 'CONTACT', 'COURSE', 'COURSE_CATEGORY', 'COURSE_MEDIA', 'STUDENT', 'ENROLMENT', 'COURSE_PAYMENT', 'COURSE_PROGRESS');

-- CreateEnum
CREATE TYPE "WebsiteCapability" AS ENUM ('WEBSITE_HUB_READ', 'WEBSITE_CREATE', 'WEBSITE_UPDATE', 'WEBSITE_ARCHIVE', 'WEBSITE_DOMAIN_MANAGE', 'WEBSITE_ADMIN_ASSIGN', 'WEBSITE_SETTINGS_MANAGE', 'WEBSITE_MEDIA_MANAGE', 'WEBSITE_DASHBOARD_READ', 'WEBSITE_REPORT_EXPORT', 'WEBSITE_BLOG_CREATE', 'WEBSITE_BLOG_UPDATE', 'WEBSITE_BLOG_PUBLISH', 'WEBSITE_BLOG_ARCHIVE', 'WEBSITE_EVENT_MANAGE', 'WEBSITE_GALLERY_MANAGE', 'STORE_PRODUCT_MANAGE', 'STORE_CATEGORY_MANAGE', 'STORE_INVENTORY_MANAGE', 'STORE_ORDER_READ', 'STORE_ORDER_MANAGE', 'STORE_CUSTOMER_READ', 'STORE_PAYMENT_READ', 'STORE_REFUND_REQUEST', 'STORE_REFUND_APPROVE', 'STORE_SHIPMENT_MANAGE', 'STORE_ENQUIRY_MANAGE', 'STORE_REPORT_READ', 'ACADEMY_COURSE_MANAGE', 'ACADEMY_COURSE_PUBLISH', 'ACADEMY_MEDIA_UPLOAD', 'ACADEMY_STUDENT_READ', 'ACADEMY_ENROLMENT_MANAGE', 'ACADEMY_PAYMENT_READ', 'ACADEMY_REPORT_READ');

-- CreateEnum
CREATE TYPE "MediaStorageClass" AS ENUM ('PUBLIC_WEBSITE_MEDIA', 'PRIVATE_COURSE_VIDEO', 'PRIVATE_COURSE_PDF', 'PRIVATE_ORDER_DOCUMENT', 'PRIVATE_PRESCRIPTION', 'PRIVATE_CUSTOMER_DOCUMENT');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('UPLOADING', 'ACTIVE', 'REPLACED', 'ARCHIVED', 'DELETED');

-- CreateEnum
CREATE TYPE "BlogStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EventMode" AS ENUM ('OFFLINE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GalleryMediaType" AS ENUM ('IMAGE', 'VIDEO_LINK');

-- CreateEnum
CREATE TYPE "ContentRecordStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CommercePaymentPurpose" AS ENUM ('CLINIC_APPOINTMENT', 'LABORATORY_ORDER', 'MEDICINE_ORDER', 'ACADEMY_COURSE');

-- CreateEnum
CREATE TYPE "CommercePayerType" AS ENUM ('STORE_CUSTOMER', 'STORE_GUEST', 'ACADEMY_STUDENT');

-- CreateEnum
CREATE TYPE "StoreCustomerStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SaleEligibility" AS ENUM ('GENERAL_SALE', 'PRESCRIPTION_REQUIRED', 'RESTRICTED', 'ONLINE_SALE_DISABLED');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('OPENING', 'PURCHASE_RECEIPT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'RESERVATION', 'RESERVATION_RELEASE', 'SALE', 'RETURN', 'DAMAGE', 'EXPIRY');

-- CreateEnum
CREATE TYPE "StoreCartStatus" AS ENUM ('ACTIVE', 'CHECKED_OUT', 'MERGED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "StoreOrderStatus" AS ENUM ('PENDING_PAYMENT', 'PENDING_REVIEW', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'REFUND_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "StorePaymentStatus" AS ENUM ('PENDING', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED', 'COD_PENDING');

-- CreateEnum
CREATE TYPE "StoreFulfilmentStatus" AS ENUM ('UNFULFILLED', 'REVIEW_HOLD', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED');

-- CreateEnum
CREATE TYPE "StorePaymentMethod" AS ENUM ('RAZORPAY', 'COD');

-- CreateEnum
CREATE TYPE "PrescriptionReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING_UPLOAD', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CouponDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StoreReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "StoreRefundStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PROCESSING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "StoreEnquiryStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "BulkImportStatus" AS ENUM ('VALIDATING', 'PREVIEW_READY', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED');

-- CreateEnum
CREATE TYPE "AcademyStudentStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CourseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CourseValidityUnit" AS ENUM ('DAYS', 'MONTHS', 'YEARS', 'LIFETIME');

-- CreateEnum
CREATE TYPE "CourseLessonContentType" AS ENUM ('VIDEO', 'PDF', 'TEXT', 'MIXED');

-- CreateEnum
CREATE TYPE "CourseAssetKind" AS ENUM ('VIDEO', 'PDF', 'POSTER', 'SUPPLEMENT');

-- CreateEnum
CREATE TYPE "CourseAssetUploadStatus" AS ENUM ('PENDING', 'UPLOADING', 'COMPLETED', 'FAILED', 'ABORTED');

-- CreateEnum
CREATE TYPE "CourseEnrolmentStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'EXPIRED', 'SUSPENDED', 'REVOKED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "CoursePurchaseStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_DOMAIN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_ADMIN_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_ADMIN_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_PERMISSION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_MEDIA_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_MEDIA_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_MEDIA_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_SCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_UNPUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_BLOG_CATEGORY_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_EVENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_EVENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_EVENT_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_EVENT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_EVENT_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_GALLERY_ALBUM_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_GALLERY_MEDIA_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_CUSTOMER_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_CUSTOMER_LOGIN';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_CUSTOMER_LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_CUSTOMER_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_CATEGORY_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRODUCT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRODUCT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRODUCT_PRICE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRODUCT_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRODUCT_BULK_IMPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_VARIANT_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_INVENTORY_ADJUSTED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_COUPON_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_ORDER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_ORDER_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_ORDER_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_PRESCRIPTION_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_SHIPMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_SHIPMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_RETURN_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_REFUND_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_REFUND_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_REFUND_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_ENQUIRY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'STORE_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_STUDENT_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_STUDENT_LOGIN';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_STUDENT_LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_STUDENT_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_CATEGORY_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_PRICE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_VALIDITY_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_COURSE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_MODULE_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_CHAPTER_MANAGED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ASSET_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ASSET_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_PURCHASE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_PURCHASE_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ENROLMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ENROLMENT_EXTENDED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ENROLMENT_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_ENROLMENT_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_REFUND_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'ACADEMY_REPORT_EXPORTED';

-- AlterTable
ALTER TABLE "payment_gateway_orders" ADD COLUMN     "payment_purpose" "CommercePaymentPurpose" NOT NULL DEFAULT 'CLINIC_APPOINTMENT',
ADD COLUMN     "website_id" UUID;

-- CreateTable
CREATE TABLE "websites" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_code" TEXT NOT NULL,
    "website_name" TEXT NOT NULL,
    "website_type" "WebsiteType" NOT NULL,
    "primary_domain" TEXT NOT NULL,
    "alternate_domains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "website_url" TEXT NOT NULL,
    "logo_asset_id" UUID,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "support_email" TEXT,
    "support_phone" TEXT,
    "default_language" TEXT NOT NULL DEFAULT 'en',
    "supported_languages" TEXT[] DEFAULT ARRAY['en']::TEXT[],
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "enabled_features" "WebsiteFeature"[] DEFAULT ARRAY[]::"WebsiteFeature"[],
    "status" "WebsiteStatus" NOT NULL DEFAULT 'ACTIVE',
    "public_api_key_hash" TEXT,
    "settings_json" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "websites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_admin_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "assigned_by" UUID,
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_admin_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "capability" "WebsiteCapability" NOT NULL,
    "is_allowed" BOOLEAN NOT NULL DEFAULT true,
    "granted_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_change_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "change_type" TEXT NOT NULL,
    "before_snapshot" JSONB,
    "after_snapshot" JSONB,
    "reason" TEXT,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_change_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_media_assets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID,
    "storage_class" "MediaStorageClass" NOT NULL,
    "storage_provider" TEXT NOT NULL DEFAULT 'local',
    "storage_key" TEXT NOT NULL,
    "thumbnail_key" TEXT,
    "original_file_name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "alt_text" TEXT,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "reference_count" INTEGER NOT NULL DEFAULT 0,
    "replaced_by_asset_id" UUID,
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "uploaded_by" UUID,
    "abandoned_after" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "website_media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_blog_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "image_asset_id" UUID,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "ContentRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "website_blog_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_blogs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "blog_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "short_description" TEXT,
    "detailed_content" TEXT NOT NULL,
    "featured_image_id" UUID,
    "featured_image_url" TEXT,
    "additional_images" JSONB NOT NULL DEFAULT '[]',
    "category_id" UUID,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "author_name" TEXT NOT NULL,
    "author_reference" TEXT,
    "reviewer_name" TEXT,
    "reviewer_designation" TEXT,
    "references" TEXT,
    "content_disclaimer" TEXT,
    "publication_date" TIMESTAMPTZ(3),
    "scheduled_publish_at" TIMESTAMPTZ(3),
    "seo_title" TEXT,
    "meta_description" TEXT,
    "meta_keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "canonical_url" TEXT,
    "og_title" TEXT,
    "og_description" TEXT,
    "og_image" TEXT,
    "image_alt_text" TEXT,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "BlogStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID,
    "updated_by" UUID,
    "published_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "website_blogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_blog_revisions" (
    "id" UUID NOT NULL,
    "blog_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "status" "BlogStatus" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_blog_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "event_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "short_description" TEXT,
    "full_description" TEXT NOT NULL,
    "featured_image_id" UUID,
    "poster_image_id" UUID,
    "additional_images" JSONB NOT NULL DEFAULT '[]',
    "event_date" DATE NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "event_mode" "EventMode" NOT NULL DEFAULT 'OFFLINE',
    "venue_name" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "google_maps_url" TEXT,
    "organizer_name" TEXT,
    "contact_person" TEXT,
    "contact_mobile" TEXT,
    "contact_email" TEXT,
    "external_registration_link" TEXT,
    "seo_title" TEXT,
    "meta_description" TEXT,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID,
    "updated_by" UUID,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "website_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_gallery_albums" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "cover_image_id" UUID,
    "cover_image_url" TEXT,
    "category" TEXT,
    "album_date" DATE,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID,
    "updated_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "website_gallery_albums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_gallery_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "album_id" UUID NOT NULL,
    "media_type" "GalleryMediaType" NOT NULL DEFAULT 'IMAGE',
    "media_asset_id" UUID,
    "media_url" TEXT,
    "thumbnail_url" TEXT,
    "title" TEXT,
    "caption" TEXT,
    "alt_text" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "ContentRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "uploaded_by" UUID,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_gallery_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_customers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "customer_code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT,
    "password_hash" TEXT NOT NULL,
    "email_verified_at" TIMESTAMPTZ(3),
    "mobile_verified_at" TIMESTAMPTZ(3),
    "communication_prefs" JSONB NOT NULL DEFAULT '{"email":true,"whatsapp":true,"sms":false}',
    "accepted_terms_version" TEXT NOT NULL DEFAULT 'v1',
    "status" "StoreCustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "password_changed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_customer_sessions" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "device_name" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_customer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_customer_refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_customer_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_customer_verification_tokens" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_customer_verification_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_guest_sessions" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "merged_to_customer_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_guest_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "parent_id" UUID,
    "description" TEXT,
    "image_asset_id" UUID,
    "image_url" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "seo_title" TEXT,
    "meta_description" TEXT,
    "status" "ContentRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_products" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "product_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "brand" TEXT,
    "manufacturer" TEXT,
    "category_id" UUID,
    "subcategory_id" UUID,
    "short_description" TEXT,
    "detailed_description" TEXT,
    "primary_image_url" TEXT,
    "additional_images" JSONB NOT NULL DEFAULT '[]',
    "usage_information" TEXT,
    "ingredients_information" TEXT,
    "product_form" TEXT,
    "pack_size" TEXT,
    "unit" TEXT,
    "original_price" DECIMAL(14,2) NOT NULL,
    "selling_price" DECIMAL(14,2) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "hsn_code" TEXT,
    "stock_quantity" INTEGER NOT NULL DEFAULT 0,
    "reserved_quantity" INTEGER NOT NULL DEFAULT 0,
    "sold_quantity" INTEGER NOT NULL DEFAULT 0,
    "damaged_quantity" INTEGER NOT NULL DEFAULT 0,
    "low_stock_threshold" INTEGER NOT NULL DEFAULT 10,
    "batch_tracking_required" BOOLEAN NOT NULL DEFAULT false,
    "expiry_tracking_required" BOOLEAN NOT NULL DEFAULT false,
    "prescription_required" BOOLEAN NOT NULL DEFAULT false,
    "sale_eligibility" "SaleEligibility" NOT NULL DEFAULT 'GENERAL_SALE',
    "shipping_weight_grams" INTEGER,
    "package_dimensions" JSONB,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "is_new_arrival" BOOLEAN NOT NULL DEFAULT false,
    "is_best_seller" BOOLEAN NOT NULL DEFAULT false,
    "seo_title" TEXT,
    "meta_description" TEXT,
    "image_alt_text" TEXT,
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_product_categories" (
    "product_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "store_product_categories_pkey" PRIMARY KEY ("product_id","category_id")
);

-- CreateTable
CREATE TABLE "store_product_variants" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "variant_name" TEXT NOT NULL,
    "attribute_key" TEXT NOT NULL,
    "attribute_values" JSONB NOT NULL,
    "original_price" DECIMAL(14,2) NOT NULL,
    "selling_price" DECIMAL(14,2) NOT NULL,
    "stock_quantity" INTEGER NOT NULL DEFAULT 0,
    "reserved_quantity" INTEGER NOT NULL DEFAULT 0,
    "sold_quantity" INTEGER NOT NULL DEFAULT 0,
    "damaged_quantity" INTEGER NOT NULL DEFAULT 0,
    "shipping_weight_grams" INTEGER,
    "image_url" TEXT,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_inventory_batches" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reserved_quantity" INTEGER NOT NULL DEFAULT 0,
    "damaged_quantity" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_inventory_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_inventory_movements" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "batch_number" TEXT,
    "movement_type" "InventoryMovementType" NOT NULL,
    "quantity_delta" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "reason" TEXT NOT NULL,
    "performed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_inventory_reservations" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_inventory_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_product_history" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "change_type" TEXT NOT NULL,
    "before_snapshot" JSONB,
    "after_snapshot" JSONB,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_product_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_carts" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "customer_id" UUID,
    "guest_session_id" UUID,
    "coupon_id" UUID,
    "status" "StoreCartStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_cart_items" (
    "id" UUID NOT NULL,
    "cart_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "quantity" INTEGER NOT NULL,
    "saved_for_later" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_wishlist_items" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "customer_id" UUID,
    "guest_session_id" UUID,
    "product_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_customer_addresses" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "alternate_mobile" TEXT,
    "address_line_1" TEXT NOT NULL,
    "address_line_2" TEXT,
    "landmark" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'India',
    "address_type" TEXT NOT NULL DEFAULT 'HOME',
    "is_default_shipping" BOOLEAN NOT NULL DEFAULT false,
    "is_default_billing" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_coupons" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "discount_type" "CouponDiscountType" NOT NULL,
    "discount_value" DECIMAL(14,2) NOT NULL,
    "max_discount" DECIMAL(14,2),
    "min_order_value" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "applicable_product_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "applicable_category_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "start_date" TIMESTAMPTZ(3) NOT NULL,
    "expiry_date" TIMESTAMPTZ(3) NOT NULL,
    "total_usage_limit" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "per_customer_limit" INTEGER NOT NULL DEFAULT 1,
    "first_order_only" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_coupon_redemptions" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "customer_id" UUID,
    "guest_email" TEXT,
    "discount_amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "customer_id" UUID,
    "guest_session_id" UUID,
    "guest_name" TEXT,
    "guest_email" TEXT,
    "guest_phone" TEXT,
    "guest_tracking_token_hash" TEXT,
    "billing_address_snapshot" JSONB NOT NULL,
    "shipping_address_snapshot" JSONB NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "product_discount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "coupon_code" TEXT,
    "coupon_discount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "shipping_charge" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payment_method" "StorePaymentMethod" NOT NULL,
    "payment_status" "StorePaymentStatus" NOT NULL DEFAULT 'PENDING',
    "order_status" "StoreOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "fulfilment_status" "StoreFulfilmentStatus" NOT NULL DEFAULT 'UNFULFILLED',
    "prescription_review_status" "PrescriptionReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "stock_deducted" BOOLEAN NOT NULL DEFAULT false,
    "cancellation_reason" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "product_name_snapshot" TEXT NOT NULL,
    "sku_snapshot" TEXT NOT NULL,
    "variant_name_snapshot" TEXT,
    "variant_attrs_snapshot" JSONB,
    "image_snapshot" TEXT,
    "prescription_required" BOOLEAN NOT NULL DEFAULT false,
    "quantity" INTEGER NOT NULL,
    "original_price" DECIMAL(14,2) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "line_total" DECIMAL(14,2) NOT NULL,
    "batch_number" TEXT,

    CONSTRAINT "store_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_order_prescriptions" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "review_status" "PrescriptionReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_order_prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_order_activities" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT,
    "message" TEXT NOT NULL,
    "actor_type" TEXT NOT NULL DEFAULT 'SYSTEM',
    "actor_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_order_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_shipments" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MANUAL',
    "courier_name" TEXT NOT NULL,
    "awb_number" TEXT NOT NULL,
    "tracking_url" TEXT,
    "shipping_charge" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "dispatched_at" TIMESTAMPTZ(3),
    "expected_delivery_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "status" "ShipmentStatus" NOT NULL DEFAULT 'CREATED',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_shipment_events" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "location" TEXT,
    "description" TEXT NOT NULL,
    "event_time" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_shipment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_return_requests" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "StoreReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "is_damaged" BOOLEAN NOT NULL DEFAULT false,
    "admin_notes" TEXT,
    "requested_by" TEXT,
    "processed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_return_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_enquiries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "order_id" UUID,
    "order_number_ref" TEXT,
    "status" "StoreEnquiryStatus" NOT NULL DEFAULT 'NEW',
    "internal_remarks" TEXT,
    "ip_hash" TEXT,
    "handled_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_bulk_import_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "warning_rows" INTEGER NOT NULL DEFAULT 0,
    "imported_rows" INTEGER NOT NULL DEFAULT 0,
    "status" "BulkImportStatus" NOT NULL DEFAULT 'VALIDATING',
    "error_summary" JSONB NOT NULL DEFAULT '[]',
    "created_by" UUID,
    "confirmed_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_bulk_import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_bulk_import_rows" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw_data" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "product_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_bulk_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_students" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "student_code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT,
    "password_hash" TEXT NOT NULL,
    "profile_photo_url" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT NOT NULL DEFAULT 'India',
    "preferred_language" TEXT NOT NULL DEFAULT 'en',
    "email_verified_at" TIMESTAMPTZ(3),
    "mobile_verified_at" TIMESTAMPTZ(3),
    "status" "AcademyStudentStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "password_changed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_student_sessions" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "device_name" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academy_student_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_student_refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academy_student_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_student_verification_tokens" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academy_student_verification_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_course_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "thumbnail_url" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "ContentRecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_course_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_courses" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "course_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "short_description" TEXT,
    "full_description" TEXT,
    "category_id" UUID,
    "thumbnail_url" TEXT,
    "banner_url" TEXT,
    "instructor_name" TEXT,
    "instructor_designation" TEXT,
    "instructor_biography" TEXT,
    "instructor_image_url" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "original_price" DECIMAL(14,2) NOT NULL,
    "selling_price" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "validity_unit" "CourseValidityUnit" NOT NULL DEFAULT 'DAYS',
    "validity_value" INTEGER NOT NULL DEFAULT 365,
    "duration_minutes" INTEGER NOT NULL DEFAULT 0,
    "learning_outcomes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requirements" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "overview" TEXT,
    "preview_content" TEXT,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "seo_title" TEXT,
    "meta_description" TEXT,
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_course_modules" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_course_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_course_chapters" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "text_content" TEXT,
    "content_type" "CourseLessonContentType" NOT NULL DEFAULT 'MIXED',
    "estimated_duration_minutes" INTEGER NOT NULL DEFAULT 0,
    "is_preview_enabled" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_course_chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_course_assets" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "chapter_id" UUID NOT NULL,
    "kind" "CourseAssetKind" NOT NULL,
    "title" TEXT NOT NULL,
    "storage_class" "MediaStorageClass" NOT NULL,
    "storage_provider" TEXT NOT NULL DEFAULT 'local',
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL DEFAULT 0,
    "duration_seconds" INTEGER,
    "allow_download" BOOLEAN NOT NULL DEFAULT false,
    "upload_status" "CourseAssetUploadStatus" NOT NULL DEFAULT 'COMPLETED',
    "multipart_upload_id" TEXT,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "replaced_by_asset_id" UUID,
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "academy_course_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_course_purchases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "purchase_number" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "original_price_snapshot" DECIMAL(14,2) NOT NULL,
    "selling_price_snapshot" DECIMAL(14,2) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "validity_unit_snapshot" "CourseValidityUnit" NOT NULL,
    "validity_value_snapshot" INTEGER NOT NULL,
    "course_version_snapshot" INTEGER NOT NULL,
    "status" "CoursePurchaseStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "refunded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_course_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_enrolments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "enrolment_number" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "purchase_id" UUID,
    "payment_ref" TEXT,
    "enrolment_source" TEXT NOT NULL DEFAULT 'PURCHASE',
    "activated_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "validity_snapshot" JSONB NOT NULL,
    "purchase_price_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "course_version_reference" INTEGER NOT NULL DEFAULT 1,
    "access_status" "CourseEnrolmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "progress_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "completed_lessons_count" INTEGER NOT NULL DEFAULT 0,
    "total_lessons_count" INTEGER NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revocation_reason" TEXT,
    "revoked_by" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "academy_enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_lesson_progress" (
    "id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "chapter_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_position_seconds" INTEGER NOT NULL DEFAULT 0,
    "watched_duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "pdf_opened_count" INTEGER NOT NULL DEFAULT 0,
    "is_completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMPTZ(3),
    "last_accessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academy_lesson_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academy_enrolment_history" (
    "id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "from_status" "CourseEnrolmentStatus",
    "to_status" "CourseEnrolmentStatus" NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academy_enrolment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commerce_number_counters" (
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "counter_type" TEXT NOT NULL,
    "year_key" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commerce_number_counters_pkey" PRIMARY KEY ("organization_id","website_id","counter_type","year_key")
);

-- CreateTable
CREATE TABLE "commerce_invoices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "payment_purpose" "CommercePaymentPurpose" NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "payer_type" "CommercePayerType" NOT NULL,
    "payer_id" UUID,
    "payer_name_snapshot" TEXT NOT NULL,
    "payer_email_snapshot" TEXT,
    "payer_phone_snapshot" TEXT,
    "billing_address_snapshot" JSONB,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "shipping_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refunded_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "commerce_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commerce_invoice_items" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "hsn_code" TEXT,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "line_total" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "commerce_invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commerce_payment_gateway_orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "payment_purpose" "CommercePaymentPurpose" NOT NULL,
    "invoice_id" UUID NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
    "provider_order_id" TEXT NOT NULL,
    "expected_amount" DECIMAL(14,2) NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "receipt_ref" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "provider_metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "commerce_payment_gateway_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commerce_payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "payment_purpose" "CommercePaymentPurpose" NOT NULL,
    "invoice_id" UUID NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "payer_type" "CommercePayerType" NOT NULL,
    "payer_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "payment_mode" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "refunded_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL DEFAULT 'VERIFIED',
    "verification_status" TEXT NOT NULL DEFAULT 'GATEWAY_VERIFIED',
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "commerce_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commerce_refunds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "payment_purpose" "CommercePaymentPurpose" NOT NULL,
    "refund_number" TEXT NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "requested_amount" DECIMAL(14,2) NOT NULL,
    "approved_amount" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reason" TEXT NOT NULL,
    "status" "StoreRefundStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "provider" TEXT,
    "provider_refund_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "requested_by" UUID,
    "approved_by" UUID,
    "processed_by" UUID,
    "processed_at" TIMESTAMPTZ(3),
    "sanitized_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "commerce_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "websites_org_status_idx" ON "websites"("organization_id", "status");

-- CreateIndex
CREATE INDEX "websites_primary_domain_idx" ON "websites"("primary_domain");

-- CreateIndex
CREATE UNIQUE INDEX "websites_org_code_key" ON "websites"("organization_id", "website_code");

-- CreateIndex
CREATE INDEX "website_admin_assign_user_idx" ON "website_admin_assignments"("organization_id", "user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "website_admin_assign_key" ON "website_admin_assignments"("website_id", "user_id");

-- CreateIndex
CREATE INDEX "website_perm_grants_user_idx" ON "website_permission_grants"("organization_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "website_perm_grants_key" ON "website_permission_grants"("website_id", "user_id", "capability");

-- CreateIndex
CREATE INDEX "website_change_hist_idx" ON "website_change_history"("website_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "website_media_assets_storage_key_key" ON "website_media_assets"("storage_key");

-- CreateIndex
CREATE INDEX "website_media_org_web_idx" ON "website_media_assets"("organization_id", "website_id", "storage_class", "status");

-- CreateIndex
CREATE INDEX "website_media_cleanup_idx" ON "website_media_assets"("status", "abandoned_after");

-- CreateIndex
CREATE INDEX "website_blog_cats_web_status_idx" ON "website_blog_categories"("website_id", "status", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "website_blog_cats_web_slug_key" ON "website_blog_categories"("website_id", "slug");

-- CreateIndex
CREATE INDEX "website_blogs_web_pub_idx" ON "website_blogs"("website_id", "status", "publication_date");

-- CreateIndex
CREATE INDEX "website_blogs_sched_idx" ON "website_blogs"("status", "scheduled_publish_at");

-- CreateIndex
CREATE UNIQUE INDEX "website_blogs_web_slug_key" ON "website_blogs"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "website_blogs_web_code_key" ON "website_blogs"("website_id", "blog_code");

-- CreateIndex
CREATE INDEX "website_blog_revisions_idx" ON "website_blog_revisions"("blog_id", "created_at");

-- CreateIndex
CREATE INDEX "website_events_web_date_idx" ON "website_events"("website_id", "status", "event_date");

-- CreateIndex
CREATE UNIQUE INDEX "website_events_web_slug_key" ON "website_events"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "website_events_web_code_key" ON "website_events"("website_id", "event_code");

-- CreateIndex
CREATE INDEX "website_gallery_albums_web_status_idx" ON "website_gallery_albums"("website_id", "status", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "website_gallery_albums_web_slug_key" ON "website_gallery_albums"("website_id", "slug");

-- CreateIndex
CREATE INDEX "website_gallery_items_album_idx" ON "website_gallery_items"("album_id", "status", "display_order");

-- CreateIndex
CREATE INDEX "store_customers_org_web_idx" ON "store_customers"("organization_id", "website_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "store_customers_web_email_key" ON "store_customers"("website_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "store_customers_web_code_key" ON "store_customers"("website_id", "customer_code");

-- CreateIndex
CREATE INDEX "store_cust_sessions_idx" ON "store_customer_sessions"("customer_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_customer_refresh_tokens_token_hash_key" ON "store_customer_refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "store_cust_verify_idx" ON "store_customer_verification_tokens"("customer_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "store_guest_sessions_token_hash_key" ON "store_guest_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "store_guest_sessions_exp_idx" ON "store_guest_sessions"("website_id", "expires_at");

-- CreateIndex
CREATE INDEX "store_categories_tree_idx" ON "store_categories"("website_id", "parent_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "store_categories_web_slug_key" ON "store_categories"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "store_categories_web_code_key" ON "store_categories"("website_id", "category_code");

-- CreateIndex
CREATE INDEX "store_products_web_cat_idx" ON "store_products"("website_id", "status", "category_id");

-- CreateIndex
CREATE INDEX "store_products_featured_idx" ON "store_products"("website_id", "is_featured", "status");

-- CreateIndex
CREATE UNIQUE INDEX "store_products_web_sku_key" ON "store_products"("website_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "store_products_web_slug_key" ON "store_products"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "store_products_web_code_key" ON "store_products"("website_id", "product_code");

-- CreateIndex
CREATE UNIQUE INDEX "store_variants_web_sku_key" ON "store_product_variants"("website_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "store_variants_prod_attr_key" ON "store_product_variants"("product_id", "attribute_key");

-- CreateIndex
CREATE INDEX "store_inv_batches_exp_idx" ON "store_inventory_batches"("website_id", "expiry_date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "store_inv_batches_key" ON "store_inventory_batches"("product_id", "variant_id", "batch_number");

-- CreateIndex
CREATE INDEX "store_inv_movements_prod_idx" ON "store_inventory_movements"("product_id", "created_at");

-- CreateIndex
CREATE INDEX "store_inv_reservations_exp_idx" ON "store_inventory_reservations"("status", "expires_at");

-- CreateIndex
CREATE INDEX "store_inv_reservations_order_idx" ON "store_inventory_reservations"("order_id");

-- CreateIndex
CREATE INDEX "store_product_hist_idx" ON "store_product_history"("product_id", "created_at");

-- CreateIndex
CREATE INDEX "store_carts_cust_idx" ON "store_carts"("customer_id", "status");

-- CreateIndex
CREATE INDEX "store_carts_guest_idx" ON "store_carts"("guest_session_id", "status");

-- CreateIndex
CREATE INDEX "store_carts_exp_idx" ON "store_carts"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_cart_items_unique" ON "store_cart_items"("cart_id", "product_id", "variant_id");

-- CreateIndex
CREATE INDEX "store_wishlist_cust_idx" ON "store_wishlist_items"("customer_id");

-- CreateIndex
CREATE INDEX "store_wishlist_guest_idx" ON "store_wishlist_items"("guest_session_id");

-- CreateIndex
CREATE INDEX "store_cust_addr_idx" ON "store_customer_addresses"("customer_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_coupons_web_code_key" ON "store_coupons"("website_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "store_coupon_redemptions_order_id_key" ON "store_coupon_redemptions"("order_id");

-- CreateIndex
CREATE INDEX "store_coupon_redemp_cust_idx" ON "store_coupon_redemptions"("coupon_id", "customer_id");

-- CreateIndex
CREATE INDEX "store_orders_org_status_idx" ON "store_orders"("organization_id", "website_id", "order_status", "created_at");

-- CreateIndex
CREATE INDEX "store_orders_cust_idx" ON "store_orders"("customer_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_web_num_key" ON "store_orders"("website_id", "order_number");

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_web_idem_key" ON "store_orders"("website_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "store_order_items_order_idx" ON "store_order_items"("order_id");

-- CreateIndex
CREATE INDEX "store_order_rx_order_idx" ON "store_order_prescriptions"("order_id");

-- CreateIndex
CREATE INDEX "store_order_activity_idx" ON "store_order_activities"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "store_shipments_order_idx" ON "store_shipments"("order_id");

-- CreateIndex
CREATE INDEX "store_shipments_awb_idx" ON "store_shipments"("awb_number");

-- CreateIndex
CREATE INDEX "store_shipment_events_idx" ON "store_shipment_events"("shipment_id", "event_time");

-- CreateIndex
CREATE INDEX "store_returns_order_idx" ON "store_return_requests"("order_id");

-- CreateIndex
CREATE INDEX "store_enquiries_web_status_idx" ON "store_enquiries"("website_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_bulk_import_idem_key" ON "store_bulk_import_jobs"("website_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "store_bulk_import_rows_idx" ON "store_bulk_import_rows"("job_id", "row_number");

-- CreateIndex
CREATE INDEX "academy_students_org_web_idx" ON "academy_students"("organization_id", "website_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "academy_students_web_email_key" ON "academy_students"("website_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "academy_students_web_code_key" ON "academy_students"("website_id", "student_code");

-- CreateIndex
CREATE INDEX "academy_student_sessions_idx" ON "academy_student_sessions"("student_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "academy_student_refresh_tokens_token_hash_key" ON "academy_student_refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "academy_student_verify_idx" ON "academy_student_verification_tokens"("student_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "academy_course_cats_web_slug_key" ON "academy_course_categories"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "academy_course_cats_web_code_key" ON "academy_course_categories"("website_id", "category_code");

-- CreateIndex
CREATE INDEX "academy_courses_web_cat_idx" ON "academy_courses"("website_id", "status", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "academy_courses_web_slug_key" ON "academy_courses"("website_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "academy_courses_web_code_key" ON "academy_courses"("website_id", "course_code");

-- CreateIndex
CREATE INDEX "academy_modules_course_idx" ON "academy_course_modules"("course_id", "display_order");

-- CreateIndex
CREATE INDEX "academy_chapters_module_idx" ON "academy_course_chapters"("module_id", "display_order");

-- CreateIndex
CREATE INDEX "academy_chapters_course_idx" ON "academy_course_chapters"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "academy_course_assets_storage_key_key" ON "academy_course_assets"("storage_key");

-- CreateIndex
CREATE INDEX "academy_assets_chapter_idx" ON "academy_course_assets"("chapter_id", "status");

-- CreateIndex
CREATE INDEX "academy_assets_course_idx" ON "academy_course_assets"("course_id");

-- CreateIndex
CREATE INDEX "academy_purchases_student_idx" ON "academy_course_purchases"("student_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "academy_purchases_web_num_key" ON "academy_course_purchases"("website_id", "purchase_number");

-- CreateIndex
CREATE UNIQUE INDEX "academy_purchases_web_idem_key" ON "academy_course_purchases"("website_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "academy_enrolments_purchase_id_key" ON "academy_enrolments"("purchase_id");

-- CreateIndex
CREATE INDEX "academy_enrolments_stud_course_idx" ON "academy_enrolments"("student_id", "course_id", "access_status");

-- CreateIndex
CREATE INDEX "academy_enrolments_exp_idx" ON "academy_enrolments"("access_status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "academy_enrolments_web_num_key" ON "academy_enrolments"("website_id", "enrolment_number");

-- CreateIndex
CREATE INDEX "academy_lesson_progress_stud_idx" ON "academy_lesson_progress"("student_id", "last_accessed_at");

-- CreateIndex
CREATE UNIQUE INDEX "academy_lesson_progress_key" ON "academy_lesson_progress"("enrolment_id", "chapter_id");

-- CreateIndex
CREATE INDEX "academy_enrolment_hist_idx" ON "academy_enrolment_history"("enrolment_id", "created_at");

-- CreateIndex
CREATE INDEX "commerce_invoices_purpose_idx" ON "commerce_invoices"("organization_id", "website_id", "payment_purpose");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_invoices_web_num_key" ON "commerce_invoices"("website_id", "invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_invoices_ref_key" ON "commerce_invoices"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_payment_gateway_orders_provider_order_id_key" ON "commerce_payment_gateway_orders"("provider_order_id");

-- CreateIndex
CREATE INDEX "commerce_gw_orders_ref_idx" ON "commerce_payment_gateway_orders"("website_id", "payment_purpose", "reference_id");

-- CreateIndex
CREATE INDEX "commerce_payments_report_idx" ON "commerce_payments"("organization_id", "website_id", "payment_purpose", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_payments_web_idem_key" ON "commerce_payments"("website_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_payments_provider_pid_key" ON "commerce_payments"("provider", "provider_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_refunds_provider_refund_id_key" ON "commerce_refunds"("provider_refund_id");

-- CreateIndex
CREATE INDEX "commerce_refunds_status_idx" ON "commerce_refunds"("organization_id", "website_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_refunds_web_num_key" ON "commerce_refunds"("website_id", "refund_number");

-- CreateIndex
CREATE UNIQUE INDEX "commerce_refunds_web_idem_key" ON "commerce_refunds"("website_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "websites" ADD CONSTRAINT "websites_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_admin_assignments" ADD CONSTRAINT "website_admin_assignments_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_admin_assignments" ADD CONSTRAINT "website_admin_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_permission_grants" ADD CONSTRAINT "website_permission_grants_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_permission_grants" ADD CONSTRAINT "website_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_change_history" ADD CONSTRAINT "website_change_history_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_media_assets" ADD CONSTRAINT "website_media_assets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_media_assets" ADD CONSTRAINT "website_media_assets_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_blog_categories" ADD CONSTRAINT "website_blog_categories_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_blogs" ADD CONSTRAINT "website_blogs_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_blogs" ADD CONSTRAINT "website_blogs_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "website_blog_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_blog_revisions" ADD CONSTRAINT "website_blog_revisions_blog_id_fkey" FOREIGN KEY ("blog_id") REFERENCES "website_blogs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_events" ADD CONSTRAINT "website_events_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_gallery_albums" ADD CONSTRAINT "website_gallery_albums_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_gallery_items" ADD CONSTRAINT "website_gallery_items_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "website_gallery_albums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customers" ADD CONSTRAINT "store_customers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customers" ADD CONSTRAINT "store_customers_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customer_sessions" ADD CONSTRAINT "store_customer_sessions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customer_refresh_tokens" ADD CONSTRAINT "store_customer_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "store_customer_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customer_verification_tokens" ADD CONSTRAINT "store_customer_verification_tokens_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_guest_sessions" ADD CONSTRAINT "store_guest_sessions_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "store_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "store_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "store_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_product_categories" ADD CONSTRAINT "store_product_categories_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_product_categories" ADD CONSTRAINT "store_product_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "store_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_product_variants" ADD CONSTRAINT "store_product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_batches" ADD CONSTRAINT "store_inventory_batches_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_batches" ADD CONSTRAINT "store_inventory_batches_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "store_product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_movements" ADD CONSTRAINT "store_inventory_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_movements" ADD CONSTRAINT "store_inventory_movements_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "store_product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_reservations" ADD CONSTRAINT "store_inventory_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_reservations" ADD CONSTRAINT "store_inventory_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_inventory_reservations" ADD CONSTRAINT "store_inventory_reservations_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "store_product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_product_history" ADD CONSTRAINT "store_product_history_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_carts" ADD CONSTRAINT "store_carts_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_carts" ADD CONSTRAINT "store_carts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_carts" ADD CONSTRAINT "store_carts_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "store_guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_carts" ADD CONSTRAINT "store_carts_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "store_coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_cart_items" ADD CONSTRAINT "store_cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "store_carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_cart_items" ADD CONSTRAINT "store_cart_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_cart_items" ADD CONSTRAINT "store_cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "store_product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_wishlist_items" ADD CONSTRAINT "store_wishlist_items_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_wishlist_items" ADD CONSTRAINT "store_wishlist_items_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "store_guest_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_wishlist_items" ADD CONSTRAINT "store_wishlist_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_customer_addresses" ADD CONSTRAINT "store_customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_coupons" ADD CONSTRAINT "store_coupons_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_coupons" ADD CONSTRAINT "store_coupons_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_coupon_redemptions" ADD CONSTRAINT "store_coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "store_coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_coupon_redemptions" ADD CONSTRAINT "store_coupon_redemptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "store_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "store_guest_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "store_product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_prescriptions" ADD CONSTRAINT "store_order_prescriptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_activities" ADD CONSTRAINT "store_order_activities_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_shipments" ADD CONSTRAINT "store_shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_shipment_events" ADD CONSTRAINT "store_shipment_events_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "store_shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_return_requests" ADD CONSTRAINT "store_return_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_enquiries" ADD CONSTRAINT "store_enquiries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_enquiries" ADD CONSTRAINT "store_enquiries_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_enquiries" ADD CONSTRAINT "store_enquiries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "store_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_bulk_import_jobs" ADD CONSTRAINT "store_bulk_import_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_bulk_import_jobs" ADD CONSTRAINT "store_bulk_import_jobs_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_bulk_import_rows" ADD CONSTRAINT "store_bulk_import_rows_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "store_bulk_import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_students" ADD CONSTRAINT "academy_students_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_students" ADD CONSTRAINT "academy_students_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_student_sessions" ADD CONSTRAINT "academy_student_sessions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "academy_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_student_refresh_tokens" ADD CONSTRAINT "academy_student_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academy_student_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_student_verification_tokens" ADD CONSTRAINT "academy_student_verification_tokens_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "academy_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_categories" ADD CONSTRAINT "academy_course_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_categories" ADD CONSTRAINT "academy_course_categories_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_courses" ADD CONSTRAINT "academy_courses_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_courses" ADD CONSTRAINT "academy_courses_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_courses" ADD CONSTRAINT "academy_courses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "academy_course_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_modules" ADD CONSTRAINT "academy_course_modules_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "academy_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_chapters" ADD CONSTRAINT "academy_course_chapters_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "academy_course_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_assets" ADD CONSTRAINT "academy_course_assets_chapter_id_fkey" FOREIGN KEY ("chapter_id") REFERENCES "academy_course_chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_purchases" ADD CONSTRAINT "academy_course_purchases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_purchases" ADD CONSTRAINT "academy_course_purchases_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_purchases" ADD CONSTRAINT "academy_course_purchases_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "academy_students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_course_purchases" ADD CONSTRAINT "academy_course_purchases_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "academy_courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolments" ADD CONSTRAINT "academy_enrolments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolments" ADD CONSTRAINT "academy_enrolments_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolments" ADD CONSTRAINT "academy_enrolments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "academy_students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolments" ADD CONSTRAINT "academy_enrolments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "academy_courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolments" ADD CONSTRAINT "academy_enrolments_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "academy_course_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_lesson_progress" ADD CONSTRAINT "academy_lesson_progress_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "academy_enrolments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_lesson_progress" ADD CONSTRAINT "academy_lesson_progress_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "academy_students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_lesson_progress" ADD CONSTRAINT "academy_lesson_progress_chapter_id_fkey" FOREIGN KEY ("chapter_id") REFERENCES "academy_course_chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academy_enrolment_history" ADD CONSTRAINT "academy_enrolment_history_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "academy_enrolments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_invoices" ADD CONSTRAINT "commerce_invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_invoices" ADD CONSTRAINT "commerce_invoices_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_invoice_items" ADD CONSTRAINT "commerce_invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commerce_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payment_gateway_orders" ADD CONSTRAINT "commerce_payment_gateway_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payment_gateway_orders" ADD CONSTRAINT "commerce_payment_gateway_orders_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payment_gateway_orders" ADD CONSTRAINT "commerce_payment_gateway_orders_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commerce_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payments" ADD CONSTRAINT "commerce_payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payments" ADD CONSTRAINT "commerce_payments_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_payments" ADD CONSTRAINT "commerce_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commerce_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_refunds" ADD CONSTRAINT "commerce_refunds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_refunds" ADD CONSTRAINT "commerce_refunds_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_refunds" ADD CONSTRAINT "commerce_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "commerce_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commerce_refunds" ADD CONSTRAINT "commerce_refunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commerce_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ==============================================================================
-- Phase 24 — PostgreSQL Integrity Constraints & Partial Unique Indexes
-- ==============================================================================

-- Prevent duplicate active primary domains across active/inactive websites
CREATE UNIQUE INDEX IF NOT EXISTS "websites_active_primary_domain_key"
  ON "websites" (LOWER("primary_domain"))
  WHERE "status" <> 'ARCHIVED';

-- Prevent negative stock and overselling at database level
ALTER TABLE "store_products"
  ADD CONSTRAINT "store_products_stock_nonneg_chk" CHECK ("stock_quantity" >= 0 AND "reserved_quantity" >= 0 AND "reserved_quantity" <= "stock_quantity"),
  ADD CONSTRAINT "store_products_price_nonneg_chk" CHECK ("original_price" >= 0 AND "selling_price" >= 0 AND "selling_price" <= "original_price");

ALTER TABLE "store_product_variants"
  ADD CONSTRAINT "store_variants_stock_nonneg_chk" CHECK ("stock_quantity" >= 0 AND "reserved_quantity" >= 0 AND "reserved_quantity" <= "stock_quantity"),
  ADD CONSTRAINT "store_variants_price_nonneg_chk" CHECK ("original_price" >= 0 AND "selling_price" >= 0 AND "selling_price" <= "original_price");

ALTER TABLE "store_inventory_batches"
  ADD CONSTRAINT "store_inv_batches_nonneg_chk" CHECK ("quantity" >= 0 AND "reserved_quantity" >= 0 AND "damaged_quantity" >= 0 AND "reserved_quantity" <= "quantity");

ALTER TABLE "store_cart_items"
  ADD CONSTRAINT "store_cart_items_qty_pos_chk" CHECK ("quantity" > 0);

ALTER TABLE "store_order_items"
  ADD CONSTRAINT "store_order_items_qty_pos_chk" CHECK ("quantity" > 0);

ALTER TABLE "store_orders"
  ADD CONSTRAINT "store_orders_totals_nonneg_chk" CHECK ("subtotal" >= 0 AND "grand_total" >= 0 AND "shipping_charge" >= 0 AND "tax_total" >= 0);

ALTER TABLE "academy_courses"
  ADD CONSTRAINT "academy_courses_price_nonneg_chk" CHECK ("original_price" >= 0 AND "selling_price" >= 0 AND "selling_price" <= "original_price"),
  ADD CONSTRAINT "academy_courses_validity_pos_chk" CHECK ("validity_value" >= 1 OR "validity_unit" = 'LIFETIME');

ALTER TABLE "academy_enrolments"
  ADD CONSTRAINT "academy_enrolments_progress_chk" CHECK ("progress_percent" >= 0 AND "progress_percent" <= 100);

ALTER TABLE "commerce_payments"
  ADD CONSTRAINT "commerce_payments_refund_bound_chk" CHECK ("amount" >= 0 AND "refunded_amount" >= 0 AND "refunded_amount" <= "amount");

ALTER TABLE "commerce_invoices"
  ADD CONSTRAINT "commerce_invoices_totals_nonneg_chk" CHECK ("subtotal" >= 0 AND "grand_total" >= 0 AND "paid_amount" >= 0 AND "refunded_amount" >= 0);
