import { v4 as uuidv4 } from 'uuid';

import { connectInstallationRepository } from './connect-installation-repository';

import { generateConnectInstallationCreateParams } from '../../domain/entities/testing';

it('moves the Forge mapping to the new Connect clientKey after a site import', async () => {
	const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
	const original = await connectInstallationRepository.upsert({
		...generateConnectInstallationCreateParams(),
		forgeInstallationId,
	});
	const imported = await connectInstallationRepository.upsert({
		...generateConnectInstallationCreateParams({ baseUrl: original.baseUrl }),
		forgeInstallationId,
	});
	expect(imported.id).not.toBe(original.id);
	expect(
		await connectInstallationRepository.getByForgeInstallationId(
			forgeInstallationId,
		),
	).toEqual(imported);
	expect(
		await connectInstallationRepository.getByClientKey(original.clientKey),
	).toEqual({ ...original, forgeInstallationId: undefined });
});
