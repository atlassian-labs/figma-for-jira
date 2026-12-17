import { v4 as uuidv4 } from 'uuid';

import { jiraClient } from './jira-client';
import { jiraService } from './jira-service';

import {
	generateConnectInstallation,
	generateJiraIssue,
} from '../../domain/entities/testing';
import { NotFoundHttpClientError } from '../http-client-errors';

describe('JiraIssueService.getIssueForUser', () => {
	const installation = generateConnectInstallation();
	const userId = uuidv4();
	const issue = generateJiraIssue({ id: '10003' });
	const browseGrant = { permission: 'BROWSE_PROJECTS', issues: [10003] };

	it('reads the issue when Jira grants the actor access to it', async () => {
		jest.spyOn(jiraClient, 'checkPermissions').mockResolvedValue({
			globalPermissions: [],
			projectPermissions: [browseGrant],
		});
		jest.spyOn(jiraClient, 'getIssue').mockResolvedValue(issue);

		await expect(
			jiraService.getIssueForUser(issue.id, userId, installation),
		).resolves.toBe(issue);
		expect(jiraClient.checkPermissions).toHaveBeenCalledWith(
			{
				accountId: userId,
				projectPermissions: [
					{ permissions: ['BROWSE_PROJECTS'], issues: [10003] },
				],
			},
			installation,
		);
		expect(jiraClient.getIssue).toHaveBeenCalledWith(issue.id, installation);
	});

	it('skips the issue read when the actor can browse only another issue', async () => {
		jest.spyOn(jiraClient, 'checkPermissions').mockResolvedValue({
			globalPermissions: [],
			projectPermissions: [
				{ permission: 'BROWSE_PROJECTS', issues: [10004] },
				{ permission: 'EDIT_ISSUES', issues: [10003] },
			],
		});
		const read = jest.spyOn(jiraClient, 'getIssue').mockResolvedValue(issue);

		await expect(
			jiraService.getIssueForUser(issue.id, userId, installation),
		).resolves.toBeNull();
		expect(read).not.toHaveBeenCalled();
	});

	it('returns null if the issue is no longer available after the permission check', async () => {
		jest.spyOn(jiraClient, 'checkPermissions').mockResolvedValue({
			globalPermissions: [],
			projectPermissions: [browseGrant],
		});
		jest
			.spyOn(jiraClient, 'getIssue')
			.mockRejectedValue(new NotFoundHttpClientError());

		await expect(
			jiraService.getIssueForUser(issue.id, userId, installation),
		).resolves.toBeNull();
	});
});
