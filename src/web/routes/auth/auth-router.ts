import type { NextFunction, Response } from 'express';
import { Router } from 'express';

import { receiveForgeSystemToken } from './receive-forge-system-token';
import { CHECK_AUTH_REQUEST_SCHEMA } from './schemas';
import type {
	CheckAuthRequest,
	CheckAuthResponse,
	ForgeCheckAuthRequest,
} from './types';

import { buildAppUrl } from '../../../config';
import { figmaAuthService } from '../../../infrastructure/figma';
import { checkUserFigmaAuthUseCase } from '../../../usecases';
import { requestSchemaValidationMiddleware } from '../../middleware';
import { authenticateDesignAction } from '../../middleware/jira/design-action-authentication';
import { verifyForgeRemoteRequest } from '../../middleware/jira/verify-forge-remote-request';
import type { ForgeRemoteLocals } from '../../middleware/jira/verify-forge-remote-request';

export const authRouter = Router();

authRouter.post(
	'/forgeSystemToken',
	(req, res: Response<unknown, ForgeRemoteLocals>, next) => {
		void verifyForgeRemoteRequest(req, res, next).catch(next);
	},
	(req, res, next) => {
		void receiveForgeSystemToken(req, res).catch(next);
	},
);

/**
 * Checks whether the given Atlassian user is authorized to call Figma API.
 */
function checkAuth(
	atlassianUserId: string,
	res: CheckAuthResponse,
	next: NextFunction,
) {
	const { connectInstallation } = res.locals;

	checkUserFigmaAuthUseCase
		.execute(atlassianUserId, connectInstallation)
		.then((authorized) => {
			if (authorized) {
				return res.send({ type: '3LO', authorized });
			}

			const authorizationEndpoint =
				figmaAuthService.createOAuth2AuthorizationRequest({
					atlassianUserId,
					connectInstallation,
					redirectUrl: buildAppUrl(`figma/oauth/callback`),
				});

			return res.send({
				type: '3LO',
				authorized,
				grant: { authorizationEndpoint },
			});
		})
		.catch((error) => next(error));
}

authRouter.get(
	'/checkAuth',
	authenticateDesignAction('checkAuth'),
	requestSchemaValidationMiddleware(CHECK_AUTH_REQUEST_SCHEMA),
	(req: CheckAuthRequest, res: CheckAuthResponse, next: NextFunction) =>
		checkAuth(req.query.userId, res, next),
);

authRouter.post(
	'/checkAuth',
	authenticateDesignAction('checkAuth'),
	(req: ForgeCheckAuthRequest, res: CheckAuthResponse, next: NextFunction) =>
		checkAuth(req.body.userId, res, next),
);
