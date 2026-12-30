-- CreateEnum
CREATE TYPE "CommunicationCapability" AS ENUM ('COMM_CONFIG_MANAGE', 'COMM_TEMPLATE_MANAGE', 'COMM_TEMPLATE_PUBLISH', 'COMM_MESSAGE_READ', 'COMM_MESSAGE_SEND', 'COMM_MESSAGE_RETRY', 'COMM_PREFERENCE_MANAGE', 'COMM_REPORT_READ', 'COMM_REPORT_EXPORT');

-- CreateEnum
CREATE TYPE "CommunicationChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'SMS', 'IN_APP', 'REALTIME');

-- CreateEnum
CREATE TYPE "CommunicationMessageStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUBMITTED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED', 'SUPPRESSED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "CommunicationTemplateStatus" AS ENUM ('DRAFT', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "in_app_notifications" ADD COLUMN     "action_url" TEXT,
ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'NORMAL';

-- CreateTable
CREATE TABLE "communication_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "sms_enabled" BOOLEAN NOT NULL DEFAULT false,
    "realtime_enabled" BOOLEAN NOT NULL DEFAULT true,
    "whatsapp_provider" TEXT NOT NULL DEFAULT 'meta',
    "sms_provider" TEXT,
    "default_language" TEXT NOT NULL DEFAULT 'en',
    "max_retries" INTEGER NOT NULL DEFAULT 5,
    "reminder_offsets_minutes" INTEGER[] DEFAULT ARRAY[1440, 120]::INTEGER[],
    "support_number" TEXT,
    "arrival_instructions" TEXT,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "configured_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "communication_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "capability" "CommunicationCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "template_code" TEXT NOT NULL,
    "template_name" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "status" "CommunicationTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "current_version_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "communication_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "subject" TEXT,
    "html_content" TEXT,
    "plain_text_content" TEXT NOT NULL,
    "provider_template_ref" TEXT,
    "allowed_variables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_preferences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" UUID NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT true,
    "sms_enabled" BOOLEAN NOT NULL DEFAULT true,
    "preferred_language" TEXT NOT NULL DEFAULT 'en',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "communication_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_messages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "event_type" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "recipient_type" TEXT NOT NULL DEFAULT 'PATIENT',
    "recipient_id" UUID,
    "recipient_value" TEXT NOT NULL,
    "recipient_masked" TEXT NOT NULL,
    "template_id" UUID,
    "template_code" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "subject" TEXT,
    "rendered_text" TEXT NOT NULL,
    "rendered_html" TEXT,
    "variables" JSONB,
    "status" "CommunicationMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "provider_name" TEXT,
    "provider_message_id" TEXT,
    "last_error" TEXT,
    "next_retry_at" TIMESTAMPTZ(3),
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "read_at" TIMESTAMPTZ(3),
    "dead_lettered_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "communication_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_attempts" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "provider_name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "sanitized_error" TEXT,
    "duration_ms" INTEGER,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_delivery_events" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_message_id" TEXT NOT NULL,
    "event_status" TEXT NOT NULL,
    "event_timestamp" TIMESTAMPTZ(3) NOT NULL,
    "sanitized_reason" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_delivery_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_reminders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "appointment_version" INTEGER NOT NULL,
    "offset_minutes" INTEGER NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "message_id" UUID,
    "cancelled_reason" TEXT,
    "dispatched_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "communication_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_provider_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "redacted_payload" JSONB NOT NULL,
    "processing_status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "processed_at" TIMESTAMPTZ(3),
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_provider_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "communication_configurations_organization_id_key" ON "communication_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "comm_perm_grants_lookup_idx" ON "communication_permission_grants"("organization_id", "user_id", "capability", "revoked_at");

-- CreateIndex
CREATE INDEX "comm_templates_lookup_idx" ON "communication_templates"("organization_id", "event_type", "channel", "status");

-- CreateIndex
CREATE UNIQUE INDEX "comm_templates_org_code_key" ON "communication_templates"("organization_id", "template_code", "channel", "language", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "comm_template_versions_key" ON "communication_template_versions"("template_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "comm_prefs_subject_key" ON "communication_preferences"("organization_id", "subject_type", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "communication_messages_idempotency_key_key" ON "communication_messages"("idempotency_key");

-- CreateIndex
CREATE INDEX "comm_messages_dispatch_idx" ON "communication_messages"("organization_id", "status", "scheduled_for", "next_retry_at");

-- CreateIndex
CREATE INDEX "comm_messages_provider_msg_idx" ON "communication_messages"("provider_message_id");

-- CreateIndex
CREATE INDEX "comm_messages_entity_idx" ON "communication_messages"("organization_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "comm_attempts_msg_idx" ON "communication_attempts"("message_id");

-- CreateIndex
CREATE INDEX "comm_delivery_events_msg_idx" ON "communication_delivery_events"("message_id", "event_timestamp");

-- CreateIndex
CREATE INDEX "comm_reminders_due_idx" ON "communication_reminders"("status", "scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "comm_reminders_unique_key" ON "communication_reminders"("appointment_id", "appointment_version", "offset_minutes", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "comm_provider_events_key" ON "communication_provider_events"("provider", "event_id");

-- AddForeignKey
ALTER TABLE "communication_configurations" ADD CONSTRAINT "communication_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_configurations" ADD CONSTRAINT "communication_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_permission_grants" ADD CONSTRAINT "communication_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_permission_grants" ADD CONSTRAINT "communication_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_templates" ADD CONSTRAINT "communication_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_template_versions" ADD CONSTRAINT "communication_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "communication_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_preferences" ADD CONSTRAINT "communication_preferences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_attempts" ADD CONSTRAINT "communication_attempts_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "communication_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_delivery_events" ADD CONSTRAINT "communication_delivery_events_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "communication_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_reminders" ADD CONSTRAINT "communication_reminders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
