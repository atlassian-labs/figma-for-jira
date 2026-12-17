import ddTrace from 'dd-trace';

import { processNextForgeDesignSyncJob } from './forge-design-sync-worker';
import * as handler from './handle-figma-file-update-event';

import {
	generateConnectInstallation,
	generateFigmaFileWebhook,
} from '../domain/entities/testing';
import {
	connectInstallationRepository,
	figmaFileWebhookRepository,
} from '../infrastructure/repositories';
import * as jobs from '../infrastructure/repositories/forge-design-sync-job-repository';

jest.mock('dd-trace', () => ({ dogstatsd: { increment: jest.fn() } }));

describe('Forge design sync attempt outcomes', () => {
	const installation = {
		...generateConnectInstallation(),
		forgeInstallationId: 'forge-installation',
	};
	const webhook = generateFigmaFileWebhook({
		createdBy: {
			atlassianUserId: 'user',
			connectInstallationId: installation.id,
		},
	});
	const job: jobs.ClaimedForgeDesignSyncJob = {
		id: 1n,
		jiraInstallationId: BigInt(installation.id),
		forgeInstallationId: installation.forgeInstallationId,
		webhookId: webhook.webhookId,
		fileKey: webhook.fileKey,
		isTeamWebhook: false,
		attempt: 4,
	};

	beforeEach(() => {
		jest.spyOn(jobs, 'claimForgeDesignSyncJob').mockResolvedValue(job);
		jest.spyOn(jobs, 'settleForgeDesignSyncJob').mockResolvedValue();
		jest
			.spyOn(connectInstallationRepository, 'getByForgeInstallationId')
			.mockResolvedValue(installation);
		jest
			.spyOn(figmaFileWebhookRepository, 'findByWebhookId')
			.mockResolvedValue(webhook);
		jest.spyOn(handler, 'handleFigmaFileUpdateEvent').mockResolvedValue(false);
	});

	it('records exhaustion when the final submission fails', async () => {
		await processNextForgeDesignSyncJob();
		expect(jobs.settleForgeDesignSyncJob).toHaveBeenCalledWith(job);
		expect(ddTrace.dogstatsd.increment).toHaveBeenCalledWith(
			'figma_for_jira.forge_design_sync.attempt',
			1,
			{ outcome: 'exhausted' },
		);
	});

	it('records an invalidated installation as skipped instead of a successful sync', async () => {
		jest
			.spyOn(connectInstallationRepository, 'getByForgeInstallationId')
			.mockResolvedValue(null);
		await processNextForgeDesignSyncJob();
		expect(handler.handleFigmaFileUpdateEvent).not.toHaveBeenCalled();
		expect(ddTrace.dogstatsd.increment).toHaveBeenCalledWith(
			'figma_for_jira.forge_design_sync.attempt',
			1,
			{ outcome: 'skipped' },
		);
	});

	it('records an unexpected error and leaves the lease available for recovery', async () => {
		jest
			.spyOn(connectInstallationRepository, 'getByForgeInstallationId')
			.mockRejectedValue(new Error('Database unavailable'));
		await expect(processNextForgeDesignSyncJob()).rejects.toThrow(
			'Database unavailable',
		);
		expect(jobs.settleForgeDesignSyncJob).not.toHaveBeenCalled();
		expect(ddTrace.dogstatsd.increment).toHaveBeenCalledWith(
			'figma_for_jira.forge_design_sync.attempt',
			1,
			{ outcome: 'error' },
		);
	});
});
