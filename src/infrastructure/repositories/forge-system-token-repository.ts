import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { prismaClient } from './prisma-client';

import { getConfig } from '../../config';

const ivLength = 12;
const tagLength = 16;

function encryptionKey() {
	const key = getConfig().app.forgeTokenEncryptionKey;
	if (!/^[0-9a-f]{64}$/i.test(key)) {
		throw new Error(
			'FORGE_TOKEN_ENCRYPTION_KEY must contain a 32-byte hex key.',
		);
	}
	return Buffer.from(key, 'hex');
}

function associatedData(installationId: string, cloudId: string) {
	return Buffer.from(JSON.stringify([installationId, cloudId]));
}

export const forgeSystemTokenRepository = {
	async store(
		installationId: string,
		cloudId: string,
		token: string,
		expiresAt: Date,
	): Promise<boolean> {
		const iv = randomBytes(ivLength);
		const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
		cipher.setAAD(associatedData(installationId, cloudId));
		const ciphertext = Buffer.concat([
			cipher.update(token, 'utf8'),
			cipher.final(),
		]);
		const encrypted = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);

		// Lock the mapping against a concurrent site import. A late delivery for the
		// same installation must not replace a credential with a longer lifetime.
		const db = prismaClient.get();
		const result = await db.$queryRaw<{ known: boolean }[]>`
			WITH installation AS (
				SELECT id FROM jira_connect_installation
				WHERE forge_installation_id = ${installationId} AND key = ${getConfig().app.key}
				FOR SHARE
			), refreshed AS (
				INSERT INTO jira_forge_system_token
					(connect_installation_id, forge_installation_id, cloud_id, encrypted_token, expires_at)
				SELECT id, ${installationId}, ${cloudId}::uuid, ${encrypted}, ${expiresAt} FROM installation
				ON CONFLICT (connect_installation_id) DO UPDATE SET
					forge_installation_id = EXCLUDED.forge_installation_id,
					cloud_id = EXCLUDED.cloud_id,
					encrypted_token = EXCLUDED.encrypted_token,
					expires_at = EXCLUDED.expires_at
				WHERE jira_forge_system_token.forge_installation_id <> EXCLUDED.forge_installation_id
				   OR jira_forge_system_token.expires_at <= EXCLUDED.expires_at
			)
			SELECT EXISTS (SELECT 1 FROM installation) AS known
		`;
		return result[0].known;
	},

	async get(connectInstallationId: string, forgeInstallationId: string) {
		const row = await prismaClient.get().forgeSystemToken.findFirst({
			where: {
				connectInstallationId: BigInt(connectInstallationId),
				forgeInstallationId,
				connectInstallation: { forgeInstallationId, key: getConfig().app.key },
				expiresAt: { gt: new Date() },
			},
		});
		if (!row)
			throw new Error('No current Forge system token for the installation.');
		const encrypted = row.encryptedToken;
		const decipher = createDecipheriv(
			'aes-256-gcm',
			encryptionKey(),
			encrypted.subarray(0, ivLength),
		);
		decipher.setAAD(associatedData(forgeInstallationId, row.cloudId));
		decipher.setAuthTag(encrypted.subarray(ivLength, ivLength + tagLength));
		const token = Buffer.concat([
			decipher.update(encrypted.subarray(ivLength + tagLength)),
			decipher.final(),
		]);
		return { cloudId: row.cloudId, token: token.toString('utf8') };
	},
};
