import { disconnectFigmaTeamUseCase } from './disconnect-figma-team-use-case';

import {
	generateConnectInstallation,
	generateFigmaTeam,
} from '../domain/entities/testing';
import { figmaService } from '../infrastructure/figma';
import { ConfigurationState, jiraService } from '../infrastructure/jira';
import {
	figmaTeamRepository,
	NotFoundRepositoryError,
} from '../infrastructure/repositories';

describe('disconnectFigmaTeamUseCase', () => {
	it('should delete the webhook and FigmaTeam and set unconfigured app state', async () => {
		const connectInstallation = generateConnectInstallation();
		const figmaTeam = generateFigmaTeam({
			connectInstallationId: connectInstallation.id,
		});
		jest
			.spyOn(figmaTeamRepository, 'getByTeamIdAndConnectInstallationId')
			.mockResolvedValue(figmaTeam);
		jest.spyOn(figmaService, 'tryDeleteWebhook').mockResolvedValue();
		jest.spyOn(figmaTeamRepository, 'delete').mockResolvedValue(figmaTeam);
		jest
			.spyOn(figmaTeamRepository, 'findManyByConnectInstallationId')
			.mockResolvedValue([]);
		jest
			.spyOn(jiraService, 'setAppConfigurationState')
			.mockResolvedValue(undefined);

		await disconnectFigmaTeamUseCase.execute(
			figmaTeam.teamId,
			connectInstallation,
		);

		expect(
			figmaTeamRepository.getByTeamIdAndConnectInstallationId,
		).toHaveBeenCalledWith(figmaTeam.teamId, figmaTeam.connectInstallationId);
		expect(figmaService.tryDeleteWebhook).toHaveBeenCalledWith(
			figmaTeam.webhookId,
			figmaTeam.adminInfo,
		);
		expect(figmaTeamRepository.delete).toHaveBeenCalledWith(figmaTeam.id);
		expect(
			figmaTeamRepository.findManyByConnectInstallationId,
		).toHaveBeenCalledWith(connectInstallation.id);
		expect(jiraService.setAppConfigurationState).toHaveBeenCalledWith(
			ConfigurationState.NOT_CONFIGURED,
			connectInstallation,
		);
	});

	it('should delete the webhook and FigmaTeam', async () => {
		const connectInstallation = generateConnectInstallation();
		const figmaTeam = generateFigmaTeam({
			connectInstallationId: connectInstallation.id,
		});
		jest
			.spyOn(figmaTeamRepository, 'getByTeamIdAndConnectInstallationId')
			.mockResolvedValue(figmaTeam);
		jest.spyOn(figmaService, 'tryDeleteWebhook').mockResolvedValue();
		jest.spyOn(figmaTeamRepository, 'delete').mockResolvedValue(figmaTeam);
		jest
			.spyOn(figmaTeamRepository, 'findManyByConnectInstallationId')
			.mockResolvedValue([
				generateFigmaTeam({
					connectInstallationId: connectInstallation.id,
				}),
			]);
		jest.spyOn(jiraService, 'setAppConfigurationState');

		await disconnectFigmaTeamUseCase.execute(
			figmaTeam.teamId,
			connectInstallation,
		);

		expect(
			figmaTeamRepository.getByTeamIdAndConnectInstallationId,
		).toHaveBeenCalledWith(figmaTeam.teamId, figmaTeam.connectInstallationId);
		expect(figmaService.tryDeleteWebhook).toHaveBeenCalledWith(
			figmaTeam.webhookId,
			figmaTeam.adminInfo,
		);
		expect(figmaTeamRepository.delete).toHaveBeenCalledWith(figmaTeam.id);
		expect(
			figmaTeamRepository.findManyByConnectInstallationId,
		).toHaveBeenCalledWith(connectInstallation.id);
		expect(jiraService.setAppConfigurationState).not.toHaveBeenCalled();
	});

	it.each([0, 1])(
		'should succeed when the team is already disconnected and %i teams remain',
		async (remainingTeamCount) => {
			const connectInstallation = generateConnectInstallation();
			const figmaTeam = generateFigmaTeam({
				connectInstallationId: connectInstallation.id,
			});
			jest
				.spyOn(figmaTeamRepository, 'getByTeamIdAndConnectInstallationId')
				.mockRejectedValue(
					new NotFoundRepositoryError('Figma team is not found.'),
				);
			jest.spyOn(figmaService, 'tryDeleteWebhook');
			jest.spyOn(figmaTeamRepository, 'delete');
			jest
				.spyOn(figmaTeamRepository, 'findManyByConnectInstallationId')
				.mockResolvedValue(remainingTeamCount === 0 ? [] : [figmaTeam]);
			jest.spyOn(jiraService, 'setAppConfigurationState').mockResolvedValue();

			await disconnectFigmaTeamUseCase.execute(
				'missing-team',
				connectInstallation,
			);

			expect(figmaService.tryDeleteWebhook).not.toHaveBeenCalled();
			expect(figmaTeamRepository.delete).not.toHaveBeenCalled();
			expect(
				figmaTeamRepository.findManyByConnectInstallationId,
			).toHaveBeenCalledWith(connectInstallation.id);
			if (remainingTeamCount === 0) {
				expect(jiraService.setAppConfigurationState).toHaveBeenCalledWith(
					ConfigurationState.NOT_CONFIGURED,
					connectInstallation,
				);
			} else {
				expect(jiraService.setAppConfigurationState).not.toHaveBeenCalled();
			}
		},
	);

	it('should propagate unexpected lookup failures', async () => {
		const error = new Error('Database unavailable');
		jest
			.spyOn(figmaTeamRepository, 'getByTeamIdAndConnectInstallationId')
			.mockRejectedValue(error);
		jest.spyOn(figmaTeamRepository, 'findManyByConnectInstallationId');

		await expect(
			disconnectFigmaTeamUseCase.execute(
				'team-id',
				generateConnectInstallation(),
			),
		).rejects.toBe(error);

		expect(
			figmaTeamRepository.findManyByConnectInstallationId,
		).not.toHaveBeenCalled();
	});
});
