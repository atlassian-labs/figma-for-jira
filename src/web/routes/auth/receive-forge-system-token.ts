import { isJsonObject, safeJsonParse } from 'aws-jwt-verify/safe-json-parse';
import type { Request, Response } from 'express';

import { getConfig } from '../../../config';
import { forgeSystemTokenRepository } from '../../../infrastructure/repositories/forge-system-token-repository';
import { forgeInvocationVerifier } from '../../middleware/jira/forge-invocation-verifier';

export async function receiveForgeSystemToken(req: Request, res: Response) {
	const authorization = req.get('Authorization');
	const token = req.get('x-forge-oauth-system');
	const { forgeAppId, forgeEnvironment } = getConfig().app;
	if (!forgeAppId || !authorization?.startsWith('Bearer ') || !token) {
		return res.sendStatus(401);
	}

	let installationId: string;
	let cloudId: string;
	let expiresAt: Date;
	try {
		const { app, exp } = await forgeInvocationVerifier.verify(
			authorization.slice(7),
			{ audience: forgeAppId },
		);
		if (
			!exp ||
			!isJsonObject(app) ||
			app.id !== forgeAppId ||
			typeof app.installationId !== 'string' ||
			!app.installationId ||
			!isJsonObject(app.environment) ||
			app.environment.type !== forgeEnvironment ||
			!isJsonObject(app.module) ||
			!isJsonObject(app.installation) ||
			!Array.isArray(app.installation.contexts)
		) {
			return res.sendStatus(401);
		}
		const module = app.module;
		const expectedModule =
			(module.type === 'core:endpoint' && module.key === 'jira-design-token') ||
			(module.type === 'core:scheduledTrigger' &&
				module.key === 'refresh-jira-design-token') ||
			(module.type === 'core:trigger' &&
				module.key === 'seed-jira-design-token');
		const sites = app.installation.contexts.filter(
			(c) => isJsonObject(c) && c.name === 'jira',
		);
		const site = sites[0];
		if (
			!expectedModule ||
			sites.length !== 1 ||
			!isJsonObject(site) ||
			typeof site.cloudId !== 'string' ||
			!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(site.cloudId) ||
			site.apiBaseUrl !== `https://api.atlassian.com/ex/jira/${site.cloudId}`
		) {
			return res.sendStatus(401);
		}
		// Only the signed invocation selects the installation and gateway. Forge
		// documents the OAuth token's exp claim for cache expiration.
		const parts = token.split('.');
		if (parts.length !== 3) return res.sendStatus(401);
		const payload = safeJsonParse(
			Buffer.from(parts[1], 'base64url').toString('utf8'),
		);
		const expiry = isJsonObject(payload) ? payload.exp : undefined;
		if (
			typeof expiry !== 'number' ||
			!Number.isSafeInteger(expiry) ||
			expiry <= Date.now() / 1000
		)
			return res.sendStatus(401);
		expiresAt = new Date(expiry * 1000);
		if (!Number.isFinite(expiresAt.getTime())) return res.sendStatus(401);
		installationId = app.installationId;
		cloudId = site.cloudId.toLowerCase();
	} catch {
		return res.sendStatus(401);
	}
	const known = await forgeSystemTokenRepository.store(
		installationId,
		cloudId,
		token,
		expiresAt,
	);
	// The signed Connect installed callback may still be binding the installation.
	return res.sendStatus(known ? 204 : 503);
}
