import { CauseAwareError } from '../common/errors';

export class HttpClientError extends CauseAwareError {
	readonly response?: unknown;
	readonly status?: number;
	readonly code?: string;

	constructor(message?: string, response?: unknown, cause?: Error) {
		super(message, cause);
		// Callers inspect API error bodies, but those bodies can contain secrets or
		// a response stream with its original request. Keep them out of error logs.
		Object.defineProperty(this, 'response', { value: response });
	}
}

export class BadRequestHttpClientError extends HttpClientError {}

export class NotFoundHttpClientError extends HttpClientError {}

export class UnauthorizedHttpClientError extends HttpClientError {}

export class ForbiddenHttpClientError extends HttpClientError {}

export class RateLimitHttpClientError extends HttpClientError {}
