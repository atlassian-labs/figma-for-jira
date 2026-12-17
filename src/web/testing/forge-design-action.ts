import { AsymmetricAlgorithm, encodeAsymmetric } from 'atlassian-jwt';
import nock from 'nock';

import { generateKeyPairSync } from 'node:crypto';

import { getConfig } from '../../config';

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
	modulusLength: 2048,
});
const kid = 'test-forge-key';

export function forgeDesignActionAuthorization(
	endpoint: string,
	installationId: string,
	audience = getConfig().app.forgeAppId,
	claims: { providerKey?: string; principal?: string; cloudId?: string } = {},
): string {
	return forgeAuthorization(
		{
			id: audience,
			installationId,
			module:
				claims.providerKey !== undefined
					? { type: 'devops:designInfoProvider', key: claims.providerKey }
					: { type: 'core:endpoint', key: endpoint },
		},
		audience,
		claims.principal,
		claims.cloudId,
	);
}

export function forgeAuthorization(
	app: Record<string, unknown>,
	audience = getConfig().app.forgeAppId,
	principal?: string,
	cloudId?: string,
): string {
	nock('https://forge.cdn.prod.atlassian-dev.net')
		.get('/.well-known/jwks.json')
		.reply(200, {
			keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }],
		});
	const token = encodeAsymmetric(
		{
			iss: 'forge/invocation-token',
			principal,
			context: { cloudId },
			aud: audience,
			exp: Math.floor(Date.now() / 1000) + 60,
			app,
		},
		privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
		AsymmetricAlgorithm.RS256,
		{ kid },
	);
	return `Bearer ${token}`;
}

export function forgeTokenInvocation(
	installationId: string,
	cloudId: string,
	overrides: Record<string, unknown> = {},
) {
	return forgeAuthorization({
		id: getConfig().app.forgeAppId,
		environment: { type: 'DEVELOPMENT' },
		module: { type: 'core:scheduledTrigger', key: 'refresh-jira-design-token' },
		installationId,
		installation: {
			contexts: [
				{
					name: 'jira',
					cloudId,
					apiBaseUrl: `https://api.atlassian.com/ex/jira/${cloudId}`,
				},
			],
		},
		...overrides,
	});
}

export function exampleSystemToken(secondsToExpiry: number) {
	const payload = Buffer.from(
		JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secondsToExpiry }),
	).toString('base64url');
	return `e30.${payload}.fixture`;
}
