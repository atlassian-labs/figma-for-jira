import axios from 'axios';
import ddTrace from 'dd-trace';

import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

import { handleFigmaFileUpdateEvent } from './handle-figma-file-update-event';

import { getLogger } from '../infrastructure';
import {
	connectInstallationRepository,
	figmaFileWebhookRepository,
	figmaTeamRepository,
} from '../infrastructure/repositories';
import {
	type ClaimedForgeDesignSyncJob,
	claimForgeDesignSyncJob,
	settleForgeDesignSyncJob,
} from '../infrastructure/repositories/forge-design-sync-job-repository';
import type { FigmaWebhookInfo } from '../web/routes/figma';

// Bound outgoing API requests to this attempt, before the five-minute lease expires.
const requestDeadline = new AsyncLocalStorage<AbortSignal>();
axios.interceptors.request.use(
	(config) => {
		config.signal = requestDeadline.getStore();
		return config;
	},
	undefined,
	{
		synchronous: true,
		runWhen: () => requestDeadline.getStore() !== undefined,
	},
);

async function findWebhook(
	job: ClaimedForgeDesignSyncJob,
	installationId: string,
): Promise<FigmaWebhookInfo | null> {
	if (job.isTeamWebhook) {
		const figmaTeam = await figmaTeamRepository.findByWebhookId(job.webhookId);
		return figmaTeam?.connectInstallationId === installationId
			? { webhookType: 'team', figmaTeam }
			: null;
	}
	const figmaFileWebhook = await figmaFileWebhookRepository.findByWebhookId(
		job.webhookId,
	);
	return figmaFileWebhook?.createdBy.connectInstallationId === installationId
		? { webhookType: 'file', figmaFileWebhook }
		: null;
}

const retryMinutes = [5, 30, 180];

async function syncIfStillInstalled(job: ClaimedForgeDesignSyncJob) {
	const installation =
		await connectInstallationRepository.getByForgeInstallationId(
			job.forgeInstallationId,
		);
	// An uninstall, site import or deleted webhook invalidates this update.
	if (installation?.id !== job.jiraInstallationId.toString()) return 'skipped';
	const webhook = await findWebhook(job, installation.id);
	if (!webhook) return 'skipped';
	return handleFigmaFileUpdateEvent(job.fileKey, webhook, installation);
}

export async function processNextForgeDesignSyncJob(): Promise<boolean> {
	const job = await claimForgeDesignSyncJob();
	if (!job) return false;

	let outcome = 'error';
	try {
		const result = await requestDeadline.run(
			AbortSignal.timeout(4 * 60_000),
			() => syncIfStillInstalled(job),
		);
		const delay = retryMinutes[job.attempt - 1];
		if (result === false && delay !== undefined) {
			await settleForgeDesignSyncJob(
				job,
				new Date(Date.now() + delay * 60_000),
			);
			outcome = 'retry';
		} else {
			if (result === false)
				getLogger().error(
					{ webhookId: job.webhookId, fileKey: job.fileKey },
					'Forge design sync exhausted its retries.',
				);
			await settleForgeDesignSyncJob(job);
			outcome =
				result === false
					? 'exhausted'
					: result === 'skipped'
					? 'skipped'
					: 'succeeded';
		}
	} finally {
		// dd-trace 4.x omits the metrics client when tracing is disabled.
		ddTrace.dogstatsd?.increment(
			'figma_for_jira.forge_design_sync.attempt',
			1,
			{
				outcome,
			},
		);
	}
	return true;
}

export async function runForgeDesignSyncWorker(signal: AbortSignal) {
	while (!signal.aborted) {
		try {
			if (await processNextForgeDesignSyncJob()) continue;
		} catch (error) {
			getLogger().error(error, 'Failed to process queued Forge design sync.');
		}
		await sleep(5000, undefined, { ref: false });
	}
}
