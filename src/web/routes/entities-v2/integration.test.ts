import { HttpStatusCode } from 'axios';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';

import {
	generateGetEntityByUrlAuthorisationHeader,
	generateGetEntityByUrlRequestBody,
	generateOnEntityAssociatedAuthorisationHeader,
	generateOnEntityAssociatedRequestBody,
	generateOnEntityDisassociatedAuthorisationHeader,
	generateOnEntityDisassociatedRequestBody,
} from './testing';

import app from '../../../app';
import { buildAppUrl, getConfig } from '../../../config';
import {
	buildJiraIssueUrl,
	FigmaFileWebhookEventType,
} from '../../../domain/entities';
import {
	generateConnectInstallationCreateParams,
	generateFigmaDesignIdentifier,
	generateFigmaDesignUrl,
	generateFigmaFileKey,
	generateFigmaNodeId,
	generateFigmaOAuth2UserCredentialCreateParams,
	generateJiraIssue,
	generateJiraIssueAri,
	generateJiraIssueId,
	generateJiraIssueUrl,
} from '../../../domain/entities/testing';
import {
	generateChildNode,
	generateCreateDevResourcesRequest,
	generateCreateWebhookResponse,
	generateEmptyDevResourcesResponse,
	generateGetDevResourcesResponse,
	generateGetFileMetaResponse,
	generateGetFileResponseWithNode,
} from '../../../infrastructure/figma/figma-client/testing';
import {
	transformFileMetaToAtlassianDesign,
	transformNodeToAtlassianDesign,
} from '../../../infrastructure/figma/transformers';
import {
	associatedFigmaDesignRepository,
	connectInstallationRepository,
	figmaFileWebhookRepository,
	figmaOAuth2UserCredentialsRepository,
} from '../../../infrastructure/repositories';
import {
	generateJiraServerSymmetricJwtToken,
	mockFigmaCreateDevResourcesEndpoint,
	mockFigmaCreateWebhookEndpoint,
	mockFigmaDeleteDevResourcesEndpoint,
	mockFigmaGetDevResourcesEndpoint,
	mockFigmaGetFileEndpoint,
	mockFigmaGetFileMetaEndpoint,
	mockJiraCheckPermissionsEndpoint,
	mockJiraGetIssueEndpoint,
} from '../../testing';
import { forgeDesignActionAuthorization } from '../../testing/forge-design-action';

function mockBrowseIssuePermission(
	baseUrl: string,
	accountId: string,
	issueId: string,
	granted = true,
) {
	const id = Number(issueId);
	mockJiraCheckPermissionsEndpoint({
		baseUrl,
		request: {
			accountId,
			projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], issues: [id] }],
		},
		response: {
			globalPermissions: [],
			projectPermissions: [
				{ permission: 'BROWSE_PROJECTS', issues: granted ? [id] : [] },
			],
		},
	});
}

describe('/entities', () => {
	describe('/getEntityByUrl', () => {
		beforeEach(() => {
			jest
				.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
				.setSystemTime(Date.now());
		});

		afterEach(() => {
			jest.useRealTimers();
		});

		it.each([undefined, 'figma-integration'])(
			'returns the requested file for a matching Forge principal (provider key %s)',
			async (providerKey) => {
				const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
				const connectInstallation = await connectInstallationRepository.upsert({
					...generateConnectInstallationCreateParams(),
					forgeInstallationId,
				});
				const atlassianUserId = uuidv4();
				const figmaUserCredentials =
					await figmaOAuth2UserCredentialsRepository.upsert(
						generateFigmaOAuth2UserCredentialCreateParams({
							atlassianUserId,
							connectInstallationId: connectInstallation.id,
						}),
					);
				const figmaDesignId = generateFigmaDesignIdentifier({
					nodeId: undefined,
				});
				const inputFigmaFileUrl = generateFigmaDesignUrl({
					...figmaDesignId,
					mode: 'dev',
				});
				const figmaFileMetaResponse = generateGetFileMetaResponse();
				const expectedDesign = transformFileMetaToAtlassianDesign({
					fileKey: figmaDesignId.fileKey,
					fileMetaResponse: figmaFileMetaResponse,
				});

				mockFigmaGetFileMetaEndpoint({
					baseUrl: getConfig().figma.apiBaseUrl,
					fileKey: figmaDesignId.fileKey,
					accessToken: figmaUserCredentials.accessToken,
					response: figmaFileMetaResponse,
				});

				return request(app)
					.post(buildAppUrl('entities/getEntityByUrl').pathname)
					.send(
						generateGetEntityByUrlRequestBody({
							url: inputFigmaFileUrl.toString(),
							userId: atlassianUserId,
						}),
					)
					.set(
						'Authorization',
						forgeDesignActionAuthorization(
							'getEntityByUrl',
							forgeInstallationId,
							undefined,
							{ providerKey, principal: atlassianUserId },
						),
					)
					.set('Content-Type', 'application/json')
					.expect(HttpStatusCode.Ok)
					.expect(expectedDesign);
			},
		);

		it.each(['another-user', undefined])(
			'rejects an endpoint lookup without the requesting principal (%s)',
			async (principal) => {
				const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
				await connectInstallationRepository.upsert({
					...generateConnectInstallationCreateParams(),
					forgeInstallationId,
				});
				await request(app)
					.post(buildAppUrl('entities/getEntityByUrl').pathname)
					.send(
						generateGetEntityByUrlRequestBody({ userId: 'requesting-user' }),
					)
					.set(
						'Authorization',
						forgeDesignActionAuthorization(
							'getEntityByUrl',
							forgeInstallationId,
							undefined,
							{ principal },
						),
					)
					.expect(HttpStatusCode.Unauthorized);
			},
		);

		it('should return design for given Figma File Node URL', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: generateFigmaNodeId(),
			});
			const inputFigmaFileNodeUrl = generateFigmaDesignUrl(figmaDesignId);
			const figmaFileMetaResponse = generateGetFileMetaResponse();
			const figmaFileResponse = generateGetFileResponseWithNode({
				node: generateChildNode({ id: figmaDesignId.nodeId }),
			});
			const expectedDesign = transformNodeToAtlassianDesign({
				fileKey: figmaDesignId.fileKey,
				nodeId: figmaDesignId.nodeId!,
				fileResponse: figmaFileResponse,
				fileMetaResponse: figmaFileMetaResponse,
			});

			mockFigmaGetFileEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				query: {
					ids: figmaDesignId.nodeId!,
					depth: '0',
					node_last_modified: 'true',
				},
				response: figmaFileResponse,
			});
			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				response: figmaFileMetaResponse,
			});

			return request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send(
					generateGetEntityByUrlRequestBody({
						url: inputFigmaFileNodeUrl.toString(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateGetEntityByUrlAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok)
				.expect(expectedDesign);
		});

		it('should respond with `HTTP 400` when `user` parameter is not given', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const jwt = generateJiraServerSymmetricJwtToken({
				request: {
					method: 'POST',
					pathname: '/entities/getEntityByUrl',
				},
				connectInstallation,
			});

			return request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send({
					entity: {
						url: generateFigmaDesignUrl().toString(),
					},
				})
				.set('Authorization', `JWT ${jwt}`)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.BadRequest);
		});

		it('should respond with `HTTP 400` when given URL has unexpected format', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const jwt = generateJiraServerSymmetricJwtToken({
				request: {
					method: 'POST',
					pathname: '/entities/getEntityByUrl',
				},
				connectInstallation,
			});

			return request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send(
					generateGetEntityByUrlRequestBody({
						url: 'http://figma.com/invalid',
						userId: atlassianUserId,
					}),
				)
				.set('Authorization', `JWT ${jwt}`)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.BadRequest);
		});

		it('should respond with `HTTP 401` when given JWT token is not valid', async () => {
			const atlassianUserId = uuidv4();

			return request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send(generateGetEntityByUrlRequestBody({ userId: atlassianUserId }))
				.set('Authorization', `JWT INVALID_TOKEN`)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Unauthorized);
		});

		it('should respond with `HTTP 403` when app is authorized to access Figma on behalf of user', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();

			return request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send(generateGetEntityByUrlRequestBody({ userId: atlassianUserId }))
				.set(
					'Authorization',
					generateGetEntityByUrlAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Forbidden);
		});

		it('should respond with `HTTP 404` when design is not found', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const fileKey = generateFigmaFileKey();
			const inputFigmaUrl = generateFigmaDesignUrl({
				fileKey,
			});

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey,
				accessToken: figmaUserCredentials.accessToken,
				status: HttpStatusCode.NotFound,
			});

			await request(app)
				.post(buildAppUrl('entities/getEntityByUrl').pathname)
				.send(
					generateGetEntityByUrlRequestBody({
						url: inputFigmaUrl.toString(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateGetEntityByUrlAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.NotFound);
		});
	});

	describe('/onEntityAssociated', () => {
		it.each([
			{ signedCloud: 'another-cloud', principal: undefined },
			{ signedCloud: 'jira-cloud', principal: 'another-user' },
		])(
			'rejects a notification outside its signed site or user context',
			async ({ signedCloud, principal }) => {
				const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
				await connectInstallationRepository.upsert({
					...generateConnectInstallationCreateParams(),
					forgeInstallationId,
				});
				await request(app)
					.post(buildAppUrl('entities/onEntityAssociated').pathname)
					.send(
						generateOnEntityAssociatedRequestBody({
							cloudId: 'jira-cloud',
							userId: 'requesting-user',
						}),
					)
					.set(
						'Authorization',
						forgeDesignActionAuthorization(
							'onEntityAssociated',
							forgeInstallationId,
							undefined,
							{
								providerKey: 'figma-integration',
								cloudId: signedCloud,
								principal,
							},
						),
					)
					.expect(HttpStatusCode.Unauthorized);
			},
		);

		it('should create Figma Dev Resource and store associated Design data', async () => {
			const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
			const connectInstallation = await connectInstallationRepository.upsert({
				...generateConnectInstallationCreateParams(),
				forgeInstallationId,
			});
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const issue = generateJiraIssue();
			const cloudId = uuidv4();
			const issueAri = generateJiraIssueAri({ issueId: issue.id, cloudId });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const figmaFileMetaResponse = generateGetFileMetaResponse();

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				response: figmaFileMetaResponse,
			});
			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaCreateDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: generateCreateDevResourcesRequest({
					name: `[${issue.key}] ${issue.fields.summary}`,
					url: buildJiraIssueUrl(
						connectInstallation.baseUrl,
						issue.key,
					).toString(),
					fileKey: figmaDesignId.fileKey,
					nodeId: '0:0',
				}),
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});

			await request(app)
				.post(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						cloudId,
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					forgeDesignActionAuthorization(
						'onEntityAssociated',
						forgeInstallationId,
						undefined,
						{ providerKey: 'figma-integration', cloudId },
					),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
		});

		it('should create Figma webhooks for the file', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const figmaFileMetaResponse = generateGetFileMetaResponse();

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				response: figmaFileMetaResponse,
			});
			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaCreateDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: generateCreateDevResourcesRequest({
					name: `[${issue.key}] ${issue.fields.summary}`,
					url: buildJiraIssueUrl(
						connectInstallation.baseUrl,
						issue.key,
					).toString(),
					fileKey: figmaDesignId.fileKey,
					nodeId: '0:0',
				}),
			});

			const fileUpdateResponse = generateCreateWebhookResponse({
				eventType: FigmaFileWebhookEventType.FILE_UPDATE,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: {
					event_type: 'FILE_UPDATE',
					context: 'file',
					context_id: figmaDesignId.fileKey,
					endpoint: buildAppUrl('figma/webhook/file').toString(),
					passcode: /.+/i,
					description: 'Figma for Jira Cloud',
				},
				response: fileUpdateResponse,
			});
			const devModeStatusUpdateResponse = generateCreateWebhookResponse({
				eventType: FigmaFileWebhookEventType.DEV_MODE_STATUS_UPDATE,
			});

			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: {
					event_type: 'DEV_MODE_STATUS_UPDATE',
					context: 'file',
					context_id: figmaDesignId.fileKey,
					endpoint: buildAppUrl('figma/webhook/file').toString(),
					passcode: /.+/i,
					description: 'Figma for Jira Cloud',
				},
				response: devModeStatusUpdateResponse,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await figmaFileWebhookRepository.getAll()).toContainEqual({
				id: expect.any(String),
				webhookId: fileUpdateResponse.id,
				eventType: FigmaFileWebhookEventType.FILE_UPDATE,
				fileKey: figmaDesignId.fileKey,
				webhookPasscode: expect.any(String),
				createdBy: {
					connectInstallationId: connectInstallation.id,
					atlassianUserId,
				},
			});
			expect(await figmaFileWebhookRepository.getAll()).toContainEqual({
				id: expect.any(String),
				webhookId: devModeStatusUpdateResponse.id,
				eventType: FigmaFileWebhookEventType.DEV_MODE_STATUS_UPDATE,
				fileKey: figmaDesignId.fileKey,
				webhookPasscode: expect.any(String),
				createdBy: {
					connectInstallationId: connectInstallation.id,
					atlassianUserId,
				},
			});
		});

		it('should skip creating Figma Dev Resource when Issue with given ID is not found', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const issueId = generateJiraIssueId();
			const issueAri = generateJiraIssueAri({ issueId });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const figmaFileMetaResponse = generateGetFileMetaResponse();

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				response: figmaFileMetaResponse,
			});
			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issueId,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId,
				status: HttpStatusCode.NotFound,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).toContainEqual({
				id: expect.anything(),
				designId: figmaDesignId,
				associatedWithAri: issueAri,
				connectInstallationId: connectInstallation.id,
				inputUrl: undefined,
			});
		});

		it('should skip creating Figma Dev Resource when user is not given', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).toContainEqual({
				id: expect.anything(),
				designId: figmaDesignId,
				associatedWithAri: issueAri,
				connectInstallationId: connectInstallation.id,
				inputUrl: undefined,
			});
		});

		it('should handle when the user cannot browse the issue', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
				false,
			);
			mockFigmaCreateWebhookEndpoint({ baseUrl: getConfig().figma.apiBaseUrl });
			mockFigmaCreateWebhookEndpoint({ baseUrl: getConfig().figma.apiBaseUrl });

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					`JWT ${generateJiraServerSymmetricJwtToken({
						request: {
							method: 'PUT',
							pathname: '/entities/onEntityAssociated',
						},
						connectInstallation,
					})}`,
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).toContainEqual({
				id: expect.anything(),
				designId: figmaDesignId,
				associatedWithAri: issueAri,
				connectInstallationId: connectInstallation.id,
				inputUrl: undefined,
			});
		});

		it('should handle when app is not authorised to access Figma on behalf of user', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				status: HttpStatusCode.Forbidden,
			});
			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaCreateDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: generateCreateDevResourcesRequest({
					name: `[${issue.key}] ${issue.fields.summary}`,
					url: buildJiraIssueUrl(
						connectInstallation.baseUrl,
						issue.key,
					).toString(),
					fileKey: figmaDesignId.fileKey,
					nodeId: '0:0',
				}),
				status: HttpStatusCode.Forbidden,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).toContainEqual({
				id: expect.anything(),
				designId: figmaDesignId,
				associatedWithAri: issueAri,
				connectInstallationId: connectInstallation.id,
				inputUrl: undefined,
			});
		});

		it('should handle when Figma Dev Resource and associated Design data already exist', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			const figmaUserCredentials =
				await figmaOAuth2UserCredentialsRepository.upsert(
					generateFigmaOAuth2UserCredentialCreateParams({
						atlassianUserId,
						connectInstallationId: connectInstallation.id,
					}),
				);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});
			const figmaFileMetaResponse = generateGetFileMetaResponse();

			mockFigmaGetFileMetaEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				accessToken: figmaUserCredentials.accessToken,
				response: figmaFileMetaResponse,
			});
			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaCreateDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				request: generateCreateDevResourcesRequest({
					name: `[${issue.key}] ${issue.fields.summary}`,
					url: buildJiraIssueUrl(
						connectInstallation.baseUrl,
						issue.key,
					).toString(),
					fileKey: figmaDesignId.fileKey,
					nodeId: '0:0',
				}),
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});
			mockFigmaCreateWebhookEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should respond with `HTTP 400` when design ID has unexpected format', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();

			await request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.send(
					generateOnEntityAssociatedRequestBody({
						entityId: '',
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityAssociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.BadRequest);
		});

		it('should respond with `HTTP 401` when given JWT token is not valid', async () => {
			return request(app)
				.put(buildAppUrl('entities/onEntityAssociated').pathname)
				.set('Authorization', `JWT INVALID_TOKEN`)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Unauthorized);
		});
	});

	describe('/onEntityDisassociated', () => {
		it('should delete Figma Dev Resource and associated Design data', async () => {
			const forgeInstallationId = `ari:cloud:ecosystem::installation/${uuidv4()}`;
			const connectInstallation = await connectInstallationRepository.upsert({
				...generateConnectInstallationCreateParams(),
				forgeInstallationId,
			});
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const cloudId = uuidv4();
			const issueAri = generateJiraIssueAri({ issueId: issue.id, cloudId });
			const devResourceId = uuidv4();
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaGetDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				nodeId: '0:0',
				response: generateGetDevResourcesResponse({
					id: devResourceId,
					url: generateJiraIssueUrl({
						baseUrl: connectInstallation.baseUrl,
						key: issue.key,
					}).toString(),
				}),
			});
			mockFigmaDeleteDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				devResourceId,
			});

			await request(app)
				.post(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						cloudId,
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					forgeDesignActionAuthorization(
						'onEntityDisassociated',
						forgeInstallationId,
						undefined,
						{ providerKey: 'figma-integration', cloudId },
					),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).not.toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should skip deleting Figma Dev Resource when Issue with given ID is not found', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issueId = generateJiraIssueId();
			const issueAri = generateJiraIssueAri({ issueId });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issueId,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId,
				status: HttpStatusCode.NotFound,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						issueId,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).not.toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should skip creating Figma Dev Resource when user is not given', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).not.toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should handle when the user cannot browse the issue', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
				false,
			);

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).not.toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should handle when app is not authorised to access Figma on behalf of user', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const devResourceId = uuidv4();
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});
			const associatedFigmaDesign =
				await associatedFigmaDesignRepository.upsert({
					designId: figmaDesignId,
					associatedWithAri: issueAri,
					connectInstallationId: connectInstallation.id,
				});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaGetDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				nodeId: '0:0',
				response: generateGetDevResourcesResponse({
					id: devResourceId,
					url: generateJiraIssueUrl({
						baseUrl: connectInstallation.baseUrl,
						key: issue.key,
					}).toString(),
				}),
			});
			mockFigmaDeleteDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				devResourceId,
				status: HttpStatusCode.Forbidden,
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
			expect(await associatedFigmaDesignRepository.getAll()).not.toContainEqual(
				associatedFigmaDesign,
			);
		});

		it('should handle when Figma Dev Resource and associated Design data do not exist', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();
			await figmaOAuth2UserCredentialsRepository.upsert(
				generateFigmaOAuth2UserCredentialCreateParams({
					atlassianUserId,
					connectInstallationId: connectInstallation.id,
				}),
			);
			const issue = generateJiraIssue();
			const issueAri = generateJiraIssueAri({ issueId: issue.id });
			const figmaDesignId = generateFigmaDesignIdentifier({
				nodeId: undefined,
			});

			mockBrowseIssuePermission(
				connectInstallation.baseUrl,
				atlassianUserId,
				issue.id,
			);
			mockJiraGetIssueEndpoint({
				baseUrl: connectInstallation.baseUrl,
				issueId: issue.id,
				response: issue,
			});
			mockFigmaGetDevResourcesEndpoint({
				baseUrl: getConfig().figma.apiBaseUrl,
				fileKey: figmaDesignId.fileKey,
				nodeId: '0:0',
				response: generateEmptyDevResourcesResponse(),
			});

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						issueId: issue.id,
						issueAri,
						entityId: figmaDesignId.toAtlassianDesignId(),
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Ok);
		});

		it('should respond with `HTTP 400` when design ID has unexpected format', async () => {
			const connectInstallation = await connectInstallationRepository.upsert(
				generateConnectInstallationCreateParams(),
			);
			const atlassianUserId = uuidv4();

			await request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.send(
					generateOnEntityDisassociatedRequestBody({
						entityId: '',
						userId: atlassianUserId,
					}),
				)
				.set(
					'Authorization',
					generateOnEntityDisassociatedAuthorisationHeader({
						connectInstallation,
					}),
				)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.BadRequest);
		});

		it('should respond with `HTTP 401` when given JWT token is not valid', async () => {
			return request(app)
				.put(buildAppUrl('entities/onEntityDisassociated').pathname)
				.set('Authorization', `JWT INVALID_TOKEN`)
				.set('Content-Type', 'application/json')
				.expect(HttpStatusCode.Unauthorized);
		});
	});
});
