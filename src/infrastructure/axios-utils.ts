import { HttpStatusCode, isAxiosError } from 'axios';

import {
	BadRequestHttpClientError,
	ForbiddenHttpClientError,
	HttpClientError,
	NotFoundHttpClientError,
	RateLimitHttpClientError,
	UnauthorizedHttpClientError,
} from './http-client-errors';
import { getLogger } from './logger';

export const withAxiosErrorTranslation = async <T>(
	fn: () => Promise<T>,
	context?: unknown,
	suppressErrorLog?: boolean,
) => {
	try {
		return await fn();
	} catch (e: unknown) {
		const error = translateAxiosError(e);
		if (!suppressErrorLog) {
			getLogger().info(
				{ err: error, context },
				'An HTTP request to the external system failed.',
			);
		}
		throw error;
	}
};

const translateAxiosError = (error: unknown): unknown => {
	if (!isAxiosError(error)) return error;

	const status = error.response?.status;
	let ErrorType: typeof HttpClientError;
	switch (status) {
		case HttpStatusCode.BadRequest:
			ErrorType = BadRequestHttpClientError;
			break;
		case HttpStatusCode.Unauthorized:
			ErrorType = UnauthorizedHttpClientError;
			break;
		case HttpStatusCode.Forbidden:
			ErrorType = ForbiddenHttpClientError;
			break;
		case HttpStatusCode.NotFound:
			ErrorType = NotFoundHttpClientError;
			break;
		case HttpStatusCode.TooManyRequests:
			ErrorType = RateLimitHttpClientError;
			break;
		default:
			ErrorType = HttpClientError;
	}
	// Axios errors retain request headers in config, request and response. Do not
	// retain the original error as a cause, including when error logging is off.
	const message = status
		? `Request failed with status code ${status}`
		: 'An HTTP request failed.';
	return Object.assign(new ErrorType(message, error.response?.data), {
		status,
		code: error.code,
	});
};
