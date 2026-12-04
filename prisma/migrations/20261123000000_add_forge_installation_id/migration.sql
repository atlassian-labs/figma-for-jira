-- AlterTable
ALTER TABLE "jira_connect_installation" ADD COLUMN     "forge_installation_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "jira_connect_installation_forge_installation_id_key" ON "jira_connect_installation"("forge_installation_id");
