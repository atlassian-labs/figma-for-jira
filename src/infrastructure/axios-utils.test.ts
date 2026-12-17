import type { AxiosResponse } from 'axios';
import { AxiosError } from 'axios';
import { pino } from 'pino';

import { Writable } from 'node:stream';

import { withAxiosErrorTranslation } from './axios-utils';
import {
	BadRequestHttpClientError,
	ForbiddenHttpClientError,
	HttpClientError,
	NotFoundHttpClientError,
	RateLimitHttpClientError,
	UnauthorizedHttpClientError,
} from './http-client-errors';
import * as logger from './logger';

import { CauseAwareError } from '../common/errors';

describe('Axios utils', () => {
	describe('withAxiosErrorTranslation', () => {
		it('throws the error if it is not an axios error', async () => {
			const error = new Error('test error');
			const result = withAxiosErrorTranslation(() => {
				throw error;
			}, 'some context');

			await expect(result).rejects.toBe(error);
		});

		it.each([
			[BadRequestHttpClientError, 'Bad request', 400],
			[UnauthorizedHttpClientError, 'Unauthorized', 401],
			[ForbiddenHttpClientError, 'Forbidden', 403],
			[NotFoundHttpClientError, 'Not found', 404],
			[RateLimitHttpClientError, 'Rate limited', 429],
			[HttpClientError, 'Internal Server Error', 500],
		])(
			'should throw %s when Axios error with HTTP status %s is caught',
			async (ErrorType, message, status) => {
				const axiosError = new AxiosError(
					message,
					undefined,
					undefined,
					undefined,
					{
						status,
					} as AxiosResponse,
				);

				const result = withAxiosErrorTranslation(() => {
					throw axiosError;
				});

				await expect(result).rejects.toBeInstanceOf(ErrorType);
			},
		);

		it.each([false, true])(
			'keeps response details without logging credentials when suppressErrorLog=%s',
			async (suppressErrorLog) => {
				const token = 'synthetic-secret-forge-token';
				let output = '';
				const log = pino(
					{ redact: logger.redactOptions },
					new Writable({
						write(chunk: Buffer, _encoding, done) {
							output += chunk.toString();
							done();
						},
					}),
				);
				jest.spyOn(logger, 'getLogger').mockReturnValue(log);
				const response = {
					err: 'Unavailable',
					message: 'Try again',
					echo: token,
				};
				const request = { _header: `Authorization: Bearer ${token}` };
				const original = new AxiosError(
					'Request failed with status code 503',
					'ERR_BAD_RESPONSE',
					undefined,
					request,
					{ status: 503, data: response, request } as AxiosResponse,
				);
				const error = await withAxiosErrorTranslation(
					() => Promise.reject(original),
					undefined,
					suppressErrorLog,
				).catch((caught: unknown) => caught);
				log.error(new CauseAwareError('Outer operation failed', error));

				expect(output).not.toContain(token);
				expect(error).toBeInstanceOf(HttpClientError);
				expect(error).toMatchObject({ status: 503, code: 'ERR_BAD_RESPONSE' });
				expect((error as HttpClientError).response).toBe(response);
				expect(output).toContain('503');
			},
		);
	});
});
