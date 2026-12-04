import type { ConnectInstallation } from '../domain/entities';
import { eventBus, getLogger } from '../infrastructure';
import { handleFigmaFileUpdateEventUseCase } from '../usecases';
import type { FigmaWebhookInfo } from '../web/routes/figma';

export const handleFigmaFileUpdateEvent = async (
	fileKey: string,
	webhookInfo: FigmaWebhookInfo,
	installation: ConnectInstallation,
): Promise<boolean> => {
	const webhookId =
		webhookInfo.webhookType === 'team'
			? webhookInfo.figmaTeam.webhookId
			: webhookInfo.figmaFileWebhook.webhookId;
	const logger = getLogger().child({
		job: 'handleFigmaFileUpdateEvent',
		webhookId,
		fileKey,
	});
	try {
		await handleFigmaFileUpdateEventUseCase.execute(
			webhookInfo,
			fileKey,
			installation,
		);
		logger.info('Figma webhook callback succeeded.');
		eventBus.emit('job.handle-figma-file-update-event.succeeded', {
			webhookId,
		});
		return true;
	} catch (e) {
		logger.error(e, 'Figma webhook callback failed.');
		eventBus.emit('job.handle-figma-file-update-event.failed', { webhookId });
		return false;
	}
};
