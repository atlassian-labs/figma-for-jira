import { HttpStatusCode } from 'axios';
import type { Response } from 'express';
import { Router } from 'express';

import {
	FIGMA_OAUTH2_CALLBACK_REQUEST_SCHEMA,
	FIGMA_WEBHOOK_EVENT_REQUEST_SCHEMA,
} from './schemas';
import type {
	FigmaFileWebhookEventRequest,
	FigmaFileWebhookEventResponse,
	FigmaOAuth2CallbackRequest,
	FigmaTeamWebhookEventRequest,
	FigmaTeamWebhookEventResponse,
	FigmaWebhookInfo,
} from './types';

import { buildAppUrl } from '../../../config';
import type { ConnectInstallation } from '../../../domain/entities';
import { getLogger } from '../../../infrastructure';
import { connectInstallationRepository } from '../../../infrastructure/repositories';
import { enqueueForgeDesignSync } from '../../../infrastructure/repositories/forge-design-sync-job-repository';
import { handleFigmaFileUpdateEvent } from '../../../jobs';
import { handleFigmaAuthorizationResponseUseCase } from '../../../usecases';
import { requestSchemaValidationMiddleware } from '../../middleware';
import {
	figmaFileWebhookAuthMiddleware,
	figmaTeamWebhookAuthMiddleware,
} from '../../middleware/figma/figma-webhook-auth-middleware';

const SUCCESS_PAGE_RELATIVE_URL = 'static/auth-result/success';
const FAILURE_PAGE_RELATIVE_URL = 'static/auth-result/failure';

export const figmaRouter = Router();

async function acceptUpdate(
	fileKey: string,
	webhook: FigmaWebhookInfo,
	res: Response<never>,
) {
	const id =
		webhook.webhookType === 'team'
			? webhook.figmaTeam.connectInstallationId
			: webhook.figmaFileWebhook.createdBy.connectInstallationId;
	const installation = await connectInstallationRepository.get(id);
	if (!installation.forgeInstallationId) {
		return acceptUpdateLegacy(fileKey, webhook, installation, res);
	}
	const webhookId =
		webhook.webhookType === 'team'
			? webhook.figmaTeam.webhookId
			: webhook.figmaFileWebhook.webhookId;
	const queued = await enqueueForgeDesignSync(
		id,
		installation.forgeInstallationId,
		webhook.webhookType,
		{ fileKey, webhookId },
	);
	return res.sendStatus(
		queued ? HttpStatusCode.Ok : HttpStatusCode.ServiceUnavailable,
	);
}

function acceptUpdateLegacy(
	fileKey: string,
	webhook: FigmaWebhookInfo,
	installation: ConnectInstallation,
	res: Response<never>,
) {
	setImmediate(
		() => void handleFigmaFileUpdateEvent(fileKey, webhook, installation),
	);
	return res.sendStatus(HttpStatusCode.Ok);
}

// If a 5xx response is returned while handling a webhook, Figma will
// retry sending the event up to 3 times at 5/30/180 minutes.
//
// see https://www.figma.com/developers/api#webhooks-v2-intro
figmaRouter.post(
	'/webhook',
	requestSchemaValidationMiddleware(FIGMA_WEBHOOK_EVENT_REQUEST_SCHEMA),
	figmaTeamWebhookAuthMiddleware,
	(
		req: FigmaTeamWebhookEventRequest,
		res: FigmaTeamWebhookEventResponse,
		next,
	) => {
		const { figmaTeam } = res.locals;

		switch (req.body.event_type) {
			case 'FILE_UPDATE': {
				return void acceptUpdate(
					req.body.file_key,
					{ figmaTeam, webhookType: 'team' },
					res,
				).catch(next);
			}
			default:
				return res.sendStatus(HttpStatusCode.Ok);
		}
	},
);

// Handles FILE_UPDATE and DEV_MODE_STATUS_UPDATE webhook events for a specific file
figmaRouter.post(
	'/webhook/file',
	requestSchemaValidationMiddleware(FIGMA_WEBHOOK_EVENT_REQUEST_SCHEMA),
	figmaFileWebhookAuthMiddleware,
	(
		req: FigmaFileWebhookEventRequest,
		res: FigmaFileWebhookEventResponse,
		next,
	) => {
		const { figmaFileWebhook } = res.locals;

		switch (req.body.event_type) {
			case 'FILE_UPDATE':
			case 'DEV_MODE_STATUS_UPDATE': {
				return void acceptUpdate(
					req.body.file_key,
					{ figmaFileWebhook, webhookType: 'file' },
					res,
				).catch(next);
			}
			default:
				return res.sendStatus(HttpStatusCode.Ok);
		}
	},
);

/**
 * A callback called by Figma authentication server with the access token included.
 *
 * @see https://www.figma.com/developers/api#authentication
 */
figmaRouter.get(
	'/oauth/callback',
	requestSchemaValidationMiddleware(FIGMA_OAUTH2_CALLBACK_REQUEST_SCHEMA),
	function (req: FigmaOAuth2CallbackRequest, res: Response) {
		const { code, state } = req.query;

		handleFigmaAuthorizationResponseUseCase
			.execute(code, state)
			.then(() => {
				const redirectUrl = buildAppUrl(SUCCESS_PAGE_RELATIVE_URL);
				res.redirect(redirectUrl.toString());
			})
			.catch((error) => {
				getLogger().error(error, 'Figma OAuth 2.0 callback failed.');
				const redirectUrl = buildAppUrl(FAILURE_PAGE_RELATIVE_URL);
				res.redirect(redirectUrl.toString());
			});
	},
);
