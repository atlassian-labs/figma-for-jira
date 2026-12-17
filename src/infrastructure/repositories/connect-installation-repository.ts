import type { ConnectInstallation as PrismaConnectInstallation } from '@prisma/client';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';

import { PrismaErrorCode } from './constants';
import { NotFoundRepositoryError } from './errors';
import { prismaClient } from './prisma-client';

import type {
	ConnectInstallation,
	ConnectInstallationCreateParams,
} from '../../domain/entities';

export class ConnectInstallationRepository {
	/**
	 * @throws {NotFoundRepositoryError} An entity is not found.
	 */
	get = async (id: string): Promise<ConnectInstallation> => {
		const dbModel = await prismaClient.get().connectInstallation.findFirst({
			where: { id: BigInt(id) },
		});
		if (dbModel === null) {
			throw new NotFoundRepositoryError(
				`Failed to find ConnectInstallation for id ${id}`,
			);
		}
		return this.mapToDomainModel(dbModel);
	};

	/**
	 * @internal
	 * Required for tests only.
	 */
	getAll = async (): Promise<ConnectInstallation[]> => {
		const dbModels = await prismaClient.get().connectInstallation.findMany();

		return dbModels.map((dbModel) => this.mapToDomainModel(dbModel));
	};

	/**
	 * @throws {NotFoundRepositoryError} An entity is not found.
	 */
	getByClientKey = async (clientKey: string): Promise<ConnectInstallation> => {
		const dbModel = await prismaClient.get().connectInstallation.findFirst({
			where: { clientKey },
		});
		if (dbModel === null) {
			throw new NotFoundRepositoryError(
				`Failed to find ConnectInstallation for clientKey ${clientKey}`,
			);
		}
		return this.mapToDomainModel(dbModel);
	};

	getByForgeInstallationId = async (
		forgeInstallationId: string,
	): Promise<ConnectInstallation | null> => {
		const row = await prismaClient.get().connectInstallation.findUnique({
			where: { forgeInstallationId },
		});
		return row && this.mapToDomainModel(row);
	};

	upsert = async (
		installation: ConnectInstallationCreateParams,
	): Promise<ConnectInstallation> => {
		const installations = prismaClient.get().connectInstallation;
		const upsert = installations.upsert({
			create: installation,
			update: installation,
			where: { clientKey: installation.clientKey },
		});
		if (!installation.forgeInstallationId) {
			return this.mapToDomainModel(await upsert);
		}

		// A Jira site import can retain the Forge installation ID but change the Connect clientKey.
		const [, row] = await prismaClient.get().$transaction([
			installations.updateMany({
				where: {
					forgeInstallationId: installation.forgeInstallationId,
					clientKey: { not: installation.clientKey },
				},
				data: { forgeInstallationId: null },
			}),
			upsert,
		]);
		return this.mapToDomainModel(row);
	};

	/**
	 * Deletes the `ConnectInstallation` and all the related entities (via a cascading deletion).
	 */
	deleteByClientKey = async (
		clientKey: string,
	): Promise<ConnectInstallation> => {
		try {
			const dbModel = await prismaClient.get().connectInstallation.delete({
				where: { clientKey },
			});
			return this.mapToDomainModel(dbModel);
		} catch (e: unknown) {
			if (
				e instanceof PrismaClientKnownRequestError &&
				e.code === PrismaErrorCode.RecordNotFound
			) {
				throw new NotFoundRepositoryError(
					'Connect installation is not found.',
					e,
				);
			}
			throw e;
		}
	};

	private mapToDomainModel = ({
		id,
		forgeInstallationId,
		key,
		clientKey,
		sharedSecret,
		baseUrl,
		displayUrl,
	}: PrismaConnectInstallation): ConnectInstallation => ({
		id: id.toString(),
		forgeInstallationId: forgeInstallationId ?? undefined,
		key,
		clientKey,
		sharedSecret,
		baseUrl,
		displayUrl,
	});
}

export const connectInstallationRepository =
	new ConnectInstallationRepository();
