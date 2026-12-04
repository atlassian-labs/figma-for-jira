BEGIN;

ALTER TABLE "jira_forge_system_token" RENAME COLUMN "connect_installation_id" TO "jira_installation_id";
ALTER TABLE "jira_forge_system_token" RENAME CONSTRAINT "jira_forge_system_token_connect_installation_id_fkey" TO "jira_forge_system_token_jira_installation_id_fkey";

COMMIT;
