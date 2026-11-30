import { ForbiddenByFigmaUseCaseResultError } from './errors';

import type { ConnectInstallation, FigmaTeam } from '../domain/entities';
import {
	figmaService,
	UnauthorizedFigmaServiceError,
} from '../infrastructure/figma';
import { ConfigurationState, jiraService } from '../infrastructure/jira';
import {
	figmaTeamRepository,
	NotFoundRepositoryError,
} from '../infrastructure/repositories';

export const disconnectFigmaTeamUseCase = {
	/**
	 * @throws {ForbiddenByFigmaUseCaseResultError} Not authorized to access Figma.
	 */
	execute: async (teamId: string, connectInstallation: ConnectInstallation) => {
		try {
			let figmaTeam: FigmaTeam | undefined;
			try {
				figmaTeam =
					await figmaTeamRepository.getByTeamIdAndConnectInstallationId(
						teamId,
						connectInstallation.id,
					);
			} catch (e: unknown) {
				if (!(e instanceof NotFoundRepositoryError)) {
					throw e;
				}
				// A repeated disconnect may refer to an already removed team connection.
			}

			if (figmaTeam) {
				await figmaService.tryDeleteWebhook(
					figmaTeam.webhookId,
					figmaTeam.adminInfo,
				);

				await figmaTeamRepository.delete(figmaTeam.id);
			}

			const configuredTeams =
				await figmaTeamRepository.findManyByConnectInstallationId(
					connectInstallation.id,
				);

			if (configuredTeams.length === 0) {
				await jiraService.setAppConfigurationState(
					ConfigurationState.NOT_CONFIGURED,
					connectInstallation,
				);
			}
		} catch (e) {
			if (e instanceof UnauthorizedFigmaServiceError) {
				throw new ForbiddenByFigmaUseCaseResultError(e);
			}

			throw e;
		}
	},
};
