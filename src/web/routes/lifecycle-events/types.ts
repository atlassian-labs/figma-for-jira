import type { Request, Response } from 'express';

export type ConnectLifecycleEventRequestLocals = {
	/** Authenticated JWT `iss` claim. */
	readonly atlassianClientKey: string;
};

export type InstalledConnectLifecycleEventRequestBody = {
	readonly key: string;
	readonly clientKey: string;
	readonly sharedSecret: string;
	readonly installationId?: string | null;
	readonly baseUrl: string;
	readonly displayUrl?: string;
};

export type InstalledConnectLifecycleEventRequest = Request<
	Record<string, never>,
	never,
	InstalledConnectLifecycleEventRequestBody,
	Record<string, never>,
	ConnectLifecycleEventRequestLocals
>;

export type UninstalledConnectLifecycleEventRequestBody = {
	readonly key: string;
	readonly clientKey: string;
	readonly baseUrl: string;
	readonly displayUrl?: string;
};

export type UninstalledConnectLifecycleEventRequest = Request<
	Record<string, never>,
	never,
	UninstalledConnectLifecycleEventRequestBody,
	Record<string, never>,
	ConnectLifecycleEventRequestLocals
>;

export type ConnectLifecycleEventResponse = Response<
	never,
	ConnectLifecycleEventRequestLocals
>;
