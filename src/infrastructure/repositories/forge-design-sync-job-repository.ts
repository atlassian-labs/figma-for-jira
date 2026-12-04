import type { ForgeDesignSyncJob } from '@prisma/client';

import { prismaClient } from './prisma-client';

import { getConfig } from '../../config';

export async function enqueueForgeDesignSync(
	jiraInstallationId: string,
	forgeInstallationId: string,
	webhookType: 'team' | 'file',
	{ webhookId, fileKey }: { webhookId: string; fileKey: string },
): Promise<boolean> {
	const isTeamWebhook = webhookType === 'team';
	// If the first token hasn't arrived or the mapping has changed, let Figma retry.
	const inserted = await prismaClient.get().$executeRaw`
		INSERT INTO jira_forge_design_sync_job
			(jira_installation_id, forge_installation_id, webhook_id, is_team_webhook, file_key)
		SELECT i.id, t.forge_installation_id, ${webhookId}, ${isTeamWebhook}, ${fileKey}
		FROM jira_connect_installation i JOIN jira_forge_system_token t ON t.jira_installation_id = i.id
		WHERE i.id = ${BigInt(jiraInstallationId)} AND i.key = ${getConfig().app.key}
			AND i.forge_installation_id = ${forgeInstallationId} AND t.forge_installation_id = i.forge_installation_id
			AND t.expires_at > NOW()
	`;
	return inserted === 1;
}

export type ClaimedForgeDesignSyncJob = Omit<ForgeDesignSyncJob, 'availableAt'>;

export async function claimForgeDesignSyncJob(): Promise<
	ClaimedForgeDesignSyncJob | undefined
> {
	// available_at is also the lease expiry. Another replica can recover a job
	// if the process exits before settling it.
	const [job] = await prismaClient.get().$queryRaw<ClaimedForgeDesignSyncJob[]>`
		UPDATE jira_forge_design_sync_job
		SET attempt = attempt + 1, available_at = NOW() + INTERVAL '5 minutes'
		WHERE id = (
			SELECT j.id FROM jira_forge_design_sync_job j
			JOIN jira_connect_installation i ON i.id = j.jira_installation_id
			WHERE j.available_at <= NOW() AND i.key = ${getConfig().app.key}
			ORDER BY j.available_at, j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
		)
		RETURNING id, attempt, jira_installation_id AS "jiraInstallationId",
			forge_installation_id AS "forgeInstallationId", webhook_id AS "webhookId",
			is_team_webhook AS "isTeamWebhook", file_key AS "fileKey"
	`;
	return job;
}

// A worker that outlived its lease must not settle another worker's attempt.
export async function settleForgeDesignSyncJob(
	{ id, attempt }: ClaimedForgeDesignSyncJob,
	retryAt?: Date,
) {
	const jobs = prismaClient.get().forgeDesignSyncJob;
	if (retryAt) {
		await jobs.updateMany({
			where: { id, attempt },
			data: { availableAt: retryAt },
		});
	} else {
		await jobs.deleteMany({ where: { id, attempt } });
	}
}
