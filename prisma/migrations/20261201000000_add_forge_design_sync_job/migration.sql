CREATE TABLE "jira_forge_design_sync_job" (
    "id" BIGSERIAL NOT NULL,
    "jira_installation_id" BIGINT NOT NULL REFERENCES "jira_connect_installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    "forge_installation_id" TEXT NOT NULL,
    "webhook_id" TEXT NOT NULL,
    "is_team_webhook" BOOLEAN NOT NULL,
    "file_key" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jira_forge_design_sync_job_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "jira_forge_design_sync_job_available_at_id_idx" ON "jira_forge_design_sync_job" ("available_at", "id");
CREATE INDEX "jira_forge_design_sync_job_jira_installation_id_idx" ON "jira_forge_design_sync_job" ("jira_installation_id");
