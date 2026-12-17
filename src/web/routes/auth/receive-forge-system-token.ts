import type { Request, Response } from 'express';

import { forgeSystemTokenRepository } from '../../../infrastructure/repositories/forge-system-token-repository';
import type { ForgeRemoteLocals } from '../../middleware/jira/verify-forge-remote-request';

export async function receiveForgeSystemToken(
	_req: Request,
	res: Response<unknown, ForgeRemoteLocals>,
) {
	const { installationId, jira, systemToken } = res.locals.forgeRemote;
	const known = await forgeSystemTokenRepository.store(
		installationId,
		jira.cloudId,
		systemToken.value,
		systemToken.expiresAt,
	);
	// The signed Connect installed callback may still be binding the installation.
	return res.sendStatus(known ? 204 : 503);
}
