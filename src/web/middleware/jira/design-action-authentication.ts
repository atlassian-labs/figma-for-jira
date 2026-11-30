import { JwtVerifier } from 'aws-jwt-verify';
import {
	isJsonObject,
	type Json,
	type JsonObject,
} from 'aws-jwt-verify/safe-json-parse';
import type { RequestHandler } from 'express';

import { jiraServerToServerSymmetricJwtAuthenticationMiddleware } from './jira-server-to-server-symmetric-jwt-authentication-middleware';

import { connectAppDescriptor } from '../../../atlassian-connect';
import { getConfig } from '../../../config';
import { connectInstallationRepository } from '../../../infrastructure/repositories';
import { UnauthorizedResponseStatusError } from '../../errors';

const verifier = JwtVerifier.create({
	issuer: 'forge/invocation-token',
	jwksUri: 'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json',
});

type DesignAction =
	keyof typeof connectAppDescriptor.modules.jiraDesignInfoProvider.actions;

function requiresUserPrincipal(endpoint: DesignAction): boolean {
	return endpoint === 'checkAuth' || endpoint === 'getEntityByUrl';
}

function matchesActionContext(
	endpoint: DesignAction,
	params: Json,
	principal: Json,
	app: JsonObject,
	context: Json,
): boolean {
	if (!isJsonObject(params)) return false;
	const actor =
		endpoint === 'checkAuth'
			? params.userId
			: isJsonObject(params.user)
			? params.user.id
			: undefined;
	const sameUser =
		typeof principal === 'string' &&
		principal.length > 0 &&
		principal === actor;
	if (requiresUserPrincipal(endpoint)) return sameUser;

	// Jira delivers association changes as service notifications. The event's
	// actor can be present even when the FIT has no user principal.
	if (principal != null && !sameUser) return false;
	const issue =
		endpoint === 'onEntityAssociated'
			? params.associatedWith
			: params.disassociatedFrom;
	if (
		!isJsonObject(issue) ||
		typeof issue.cloudId !== 'string' ||
		!issue.cloudId ||
		typeof issue.id !== 'string' ||
		issue.ari !== `ari:cloud:jira:${issue.cloudId}:issue/${issue.id}`
	)
		return false;

	if (isJsonObject(context) && typeof context.cloudId === 'string')
		return context.cloudId === issue.cloudId;
	const contexts = isJsonObject(app.installation)
		? app.installation.contexts
		: undefined;
	return (
		Array.isArray(contexts) &&
		contexts.some(
			(c) =>
				isJsonObject(c) && c.name === 'jira' && c.cloudId === issue.cloudId,
		)
	);
}

export const authenticateDesignAction =
	(endpoint: DesignAction): RequestHandler =>
	async (req, res, next) => {
		const forgeOnlyPost =
			req.method === 'POST' && endpoint !== 'getEntityByUrl';
		const authorization = req.get('Authorization');
		if (!authorization?.startsWith('Bearer ')) {
			if (forgeOnlyPost) {
				return next(
					new UnauthorizedResponseStatusError('Expected Forge invocation.'),
				);
			}
			return jiraServerToServerSymmetricJwtAuthenticationMiddleware(
				req,
				res,
				next,
			);
		}

		const audience = getConfig().app.forgeAppId;
		if (!audience) {
			return next(new Error('FORGE_APP_ID is required for Forge callbacks.'));
		}

		let installationId: string;
		try {
			const { app, exp, principal, context } = await verifier.verify(
				authorization.slice(7),
				{
					audience,
				},
			);
			if (
				!exp ||
				!isJsonObject(app) ||
				typeof app.installationId !== 'string' ||
				!app.installationId ||
				!isJsonObject(app.module)
			) {
				throw new Error('Invalid Forge endpoint invocation.');
			}
			const module = app.module;
			const expectedEndpoint =
				!forgeOnlyPost &&
				module.type === 'core:endpoint' &&
				module.key === endpoint;
			const expectedProvider =
				req.method === 'POST' &&
				module.type === 'devops:designInfoProvider' &&
				module.key === connectAppDescriptor.modules.jiraDesignInfoProvider.key;
			if (!expectedEndpoint && !expectedProvider) {
				throw new Error('Invalid Forge endpoint invocation.');
			}
			if (requiresUserPrincipal(endpoint) || expectedProvider) {
				const params = (req.method === 'GET' ? req.query : req.body) as Json;
				if (!matchesActionContext(endpoint, params, principal, app, context)) {
					throw new Error('Invalid Forge action context.');
				}
			}
			installationId = app.installationId;
		} catch (err) {
			return next(
				new UnauthorizedResponseStatusError(
					'Invalid Forge invocation.',
					undefined,
					err,
				),
			);
		}

		try {
			const installation =
				await connectInstallationRepository.getByForgeInstallationId(
					installationId,
				);
			if (!installation) {
				return next(
					new UnauthorizedResponseStatusError('Unknown Forge installation.'),
				);
			}
			res.locals.connectInstallation = installation;
			next();
		} catch (err) {
			next(err);
		}
	};
