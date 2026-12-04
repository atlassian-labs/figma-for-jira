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
	nock('https://forge.cdn.prod.atlassian-dev.net')
		.get('/.well-known/jwks.json')
		.reply(200, {
			keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }],
		});
	const token = encodeAsymmetric(
		{
			iss: 'forge/invocation-token',
			principal: claims.principal,
			context: { cloudId: claims.cloudId },
			aud: audience,
			exp: Math.floor(Date.now() / 1000) + 60,
			app: {
				id: audience,
				installationId,
				module:
					claims.providerKey !== undefined
						? { type: 'devops:designInfoProvider', key: claims.providerKey }
						: { type: 'core:endpoint', key: endpoint },
			},
		},
		privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
		AsymmetricAlgorithm.RS256,
		{ kid },
	);
	return `Bearer ${token}`;
}
