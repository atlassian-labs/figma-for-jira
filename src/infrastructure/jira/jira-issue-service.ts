import { jiraClient } from './jira-client';

import type { ConnectInstallation, JiraIssue } from '../../domain/entities';
import {
	ForbiddenHttpClientError,
	NotFoundHttpClientError,
} from '../http-client-errors';

const BROWSE_PROJECTS = 'BROWSE_PROJECTS';

export class JiraIssueService {
	/** Only read the issue with app credentials after Jira grants the actor access to that issue. */
	getIssueForUser = async (
		issueId: string,
		atlassianUserId: string,
		connectInstallation: ConnectInstallation,
	): Promise<JiraIssue | null> => {
		// Jira's bulk permissions API accepts numeric issue IDs.
		const id = Number(issueId);
		if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== issueId)
			return null;

		try {
			const { projectPermissions } = await jiraClient.checkPermissions(
				{
					accountId: atlassianUserId,
					projectPermissions: [
						{ permissions: [BROWSE_PROJECTS], issues: [id] },
					],
				},
				connectInstallation,
			);
			const canBrowseIssue = projectPermissions?.some(
				(grant) =>
					grant.permission === BROWSE_PROJECTS && grant.issues.includes(id),
			);
			if (!canBrowseIssue) return null;

			return await jiraClient.getIssue(issueId, connectInstallation);
		} catch (error) {
			if (
				error instanceof NotFoundHttpClientError ||
				error instanceof ForbiddenHttpClientError
			)
				return null;

			throw error;
		}
	};
}

export const jiraIssueService = new JiraIssueService();
