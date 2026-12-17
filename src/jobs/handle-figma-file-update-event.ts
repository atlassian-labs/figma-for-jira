import type {
	WebhookDevModeStatusUpdatePayload,
	WebhookFileUpdatePayload,
} from '@figma/rest-api-spec';

import type { ConnectInstallation } from '../domain/entities';
import { eventBus, getLogger } from '../infrastructure';
import { handleFigmaFileUpdateEventUseCase } from '../usecases';
import type { FigmaWebhookInfo } from '../web/routes/figma';

export const handleFigmaFileUpdateEvent = async (
	requestBody: WebhookFileUpdatePayload | WebhookDevModeStatusUpdatePayload,
	webhookInfo: FigmaWebhookInfo,
	installation: ConnectInstallation,
): Promise<boolean> => {
	const { file_key: fileKey, webhook_id: webhookId } = requestBody;
	const logger = getLogger().child({
		job: 'handleFigmaFileUpdateEvent',
		webhookId,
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
