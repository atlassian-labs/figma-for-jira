import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';

import app from '../../../app';
import { buildAppUrl, getConfig } from '../../../config';
import { generateConnectInstallationCreateParams } from '../../../domain/entities/testing';
import { connectInstallationRepository } from '../../../infrastructure/repositories';
import { forgeSystemTokenRepository } from '../../../infrastructure/repositories/forge-system-token-repository';
import { prismaClient } from '../../../infrastructure/repositories/prisma-client';
import {
	exampleSystemToken,
	forgeTokenInvocation,
} from '../../testing/forge-design-action';

describe('Forge system token delivery', () => {
	const key = getConfig().app.key;
	const path = buildAppUrl('auth/forgeSystemToken').pathname;
	const cloudId = uuidv4();
	const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;

	function deliver(token: string, overrides: Record<string, unknown> = {}) {
		return request(app)
			.post(path)
			.set(
				'Authorization',
				forgeTokenInvocation(forgeInstallationId, cloudId, overrides),
			)
			.set('x-forge-oauth-system', token);
	}

	it('retains the latest usable credential across reconnects and isolates a site import', async () => {
		const params = {
			...generateConnectInstallationCreateParams({ key }),
			forgeInstallationId,
		};
		const original = await connectInstallationRepository.upsert(params);
		const token = exampleSystemToken(7200);
		await deliver(token, {
			module: { type: 'core:trigger', key: 'seed-jira-design-token' },
		}).expect(204);
		await deliver(exampleSystemToken(3600)).expect(204);
		await prismaClient.disconnect();
		const row = await prismaClient.get().forgeSystemToken.findUniqueOrThrow({
			where: { jiraInstallationId: BigInt(original.id) },
		});
		expect(row.encryptedToken.includes(Buffer.from(token))).toBe(false);
		expect(
			await forgeSystemTokenRepository.get(original.id, forgeInstallationId),
		).toEqual({ cloudId, token });
		const imported = await connectInstallationRepository.upsert({
			...params,
			clientKey: uuidv4(),
		});
		await expect(
			forgeSystemTokenRepository.get(imported.id, forgeInstallationId),
		).rejects.toThrow('No current Forge system token');
		await expect(
			forgeSystemTokenRepository.get(original.id, forgeInstallationId),
		).rejects.toThrow('No current Forge system token');

		await deliver(token, {
			module: { type: 'core:endpoint', key: 'jira-design-token' },
		}).expect(204);
		await prismaClient.get().forgeSystemToken.update({
			where: { jiraInstallationId: BigInt(imported.id) },
			data: { expiresAt: new Date(0) },
		});
		await expect(
			forgeSystemTokenRepository.get(imported.id, forgeInstallationId),
		).rejects.toThrow('No current Forge system token');
	});

	it('requests redelivery until the installation is mapped to the configured app', async () => {
		const token = exampleSystemToken(7200);
		await connectInstallationRepository.upsert({
			...generateConnectInstallationCreateParams({ key: 'another-app' }),
			forgeInstallationId,
		});
		await deliver(token).expect(503);
		expect(await prismaClient.get().forgeSystemToken.count()).toBe(0);
		await connectInstallationRepository.upsert({
			...generateConnectInstallationCreateParams({ key }),
			forgeInstallationId,
		});
		await deliver(token).expect(204);
	});

	it('rejects credentials outside the configured invocation, environment and Jira context', async () => {
		await connectInstallationRepository.upsert({
			...generateConnectInstallationCreateParams({ key }),
			forgeInstallationId,
		});
		const token = exampleSystemToken(7200);
		await deliver(token, {
			module: { type: 'core:endpoint', key: 'checkAuth' },
		}).expect(401);
		await deliver(token, { environment: { type: 'PRODUCTION' } }).expect(401);
		await deliver(token, {
			installation: {
				contexts: [
					{ name: 'jira', cloudId, apiBaseUrl: 'https://example.org' },
				],
			},
		}).expect(401);
		await request(app)
			.post(path)
			.set('x-forge-oauth-system', token)
			.expect(401);
		await deliver(exampleSystemToken(-1)).expect(401);
		expect(await prismaClient.get().forgeSystemToken.count()).toBe(0);
	});
});
