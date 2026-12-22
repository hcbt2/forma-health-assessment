-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "Goal" AS ENUM ('lose', 'maintain', 'gain');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('male', 'female');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('FREE', 'ACTIVE');

-- CreateEnum
CREATE TYPE "InsightTier" AS ENUM ('BRIEF', 'DETAILED');

-- CreateEnum
CREATE TYPE "InsightStatus" AS ENUM ('RUNNING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "goal" "Goal",
    "sex" "Sex",
    "age" SMALLINT,
    "height_cm" SMALLINT,
    "weight_kg" DECIMAL(4,1),
    "target_weight_kg" DECIMAL(4,1),
    "workouts_per_week" SMALLINT,
    "preferences" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_results" (
    "id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "bmi" DECIMAL(6,2) NOT NULL,
    "daily_kcal" INTEGER NOT NULL,
    "target_date" DATE NOT NULL,
    "curve" JSONB NOT NULL,
    "algorithm_version" TEXT NOT NULL,
    "base_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "subscription_status" "SubscriptionStatus" NOT NULL DEFAULT 'FREE',
    "activated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_insights" (
    "id" UUID NOT NULL,
    "result_id" UUID NOT NULL,
    "tier" "InsightTier" NOT NULL,
    "status" "InsightStatus" NOT NULL,
    "content" JSONB,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "notice_version" TEXT NOT NULL,
    "consented_at" TIMESTAMPTZ(6) NOT NULL,
    "attempt_count" INTEGER NOT NULL,
    "attempt_id" UUID NOT NULL,
    "lease_until" TIMESTAMPTZ(6),
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_daily_usage" (
    "day" DATE NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ai_daily_usage_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_user_id_key" ON "assessments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_results_assessment_id_key" ON "assessment_results"("assessment_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_user_id_key" ON "subscriptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_insights_result_id_tier_key" ON "ai_insights"("result_id", "tier");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_insights" ADD CONSTRAINT "ai_insights_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "assessment_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "assessments"
  ADD CONSTRAINT "assessments_version_check" CHECK (version >= 0),
  ADD CONSTRAINT "assessments_age_check" CHECK (age BETWEEN 19 AND 78),
  ADD CONSTRAINT "assessments_height_check" CHECK (height_cm BETWEEN 130 AND 220),
  ADD CONSTRAINT "assessments_weight_check" CHECK (weight_kg BETWEEN 35.0 AND 250.0),
  ADD CONSTRAINT "assessments_target_weight_check" CHECK (target_weight_kg BETWEEN 35.0 AND 250.0),
  ADD CONSTRAINT "assessments_workouts_check" CHECK (workouts_per_week BETWEEN 0 AND 7),
  ADD CONSTRAINT "assessments_preferences_check" CHECK (preferences IS NULL OR jsonb_typeof(preferences) = 'object'),
  ADD CONSTRAINT "assessments_submission_check" CHECK (
    (status = 'DRAFT' AND submitted_at IS NULL) OR (
      status = 'SUBMITTED' AND submitted_at IS NOT NULL
      AND goal IS NOT NULL AND sex IS NOT NULL AND age IS NOT NULL
      AND height_cm IS NOT NULL AND weight_kg IS NOT NULL AND target_weight_kg IS NOT NULL
      AND workouts_per_week IS NOT NULL AND preferences IS NOT NULL
      AND jsonb_typeof(preferences) = 'object'
    )
  ),
  ADD CONSTRAINT "assessments_target_relationship_check" CHECK (
    goal IS NULL OR weight_kg IS NULL OR target_weight_kg IS NULL OR (
      ((goal = 'lose' AND target_weight_kg < weight_kg)
        OR (goal = 'maintain' AND target_weight_kg = weight_kg)
        OR (goal = 'gain' AND target_weight_kg > weight_kg))
      AND ABS(target_weight_kg - weight_kg) <= weight_kg * 0.3
    )
  );

ALTER TABLE "assessment_results"
  ADD CONSTRAINT "assessment_results_values_check" CHECK (
    bmi > 0 AND bmi <> 'NaN'::numeric AND daily_kcal > 0 AND target_date >= base_date
    AND CASE WHEN jsonb_typeof(curve) = 'array' THEN jsonb_array_length(curve) >= 1 ELSE false END
  );

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_activation_check" CHECK (
    (subscription_status = 'FREE' AND activated_at IS NULL)
    OR (subscription_status = 'ACTIVE' AND activated_at IS NOT NULL)
  );

ALTER TABLE "ai_insights"
  ADD CONSTRAINT "ai_insights_attempt_count_check" CHECK (attempt_count >= 1),
  ADD CONSTRAINT "ai_insights_content_check" CHECK (
    (status = 'READY' AND content IS NOT NULL AND jsonb_typeof(content) = 'object')
    OR (status IN ('RUNNING', 'FAILED') AND content IS NULL)
  ),
  ADD CONSTRAINT "ai_insights_lease_check" CHECK (status <> 'RUNNING' OR lease_until IS NOT NULL);

ALTER TABLE "ai_daily_usage"
  ADD CONSTRAINT "ai_daily_usage_calls_check" CHECK (calls >= 0);
