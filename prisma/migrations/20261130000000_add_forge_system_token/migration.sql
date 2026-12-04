-- CreateTable
CREATE TABLE "jira_forge_system_token" (
    "connect_installation_id" BIGINT NOT NULL,
    "forge_installation_id" TEXT NOT NULL,
    "cloud_id" UUID NOT NULL,
    "encrypted_token" BYTEA NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "jira_forge_system_token_pkey" PRIMARY KEY ("connect_installation_id")
);

-- AddForeignKey
ALTER TABLE "jira_forge_system_token" ADD CONSTRAINT "jira_forge_system_token_connect_installation_id_fkey" FOREIGN KEY ("connect_installation_id") REFERENCES "jira_connect_installation"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
