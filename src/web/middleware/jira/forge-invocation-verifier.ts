import { JwtVerifier } from 'aws-jwt-verify';

export const forgeInvocationVerifier = JwtVerifier.create({
	issuer: 'forge/invocation-token',
	jwksUri: 'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json',
});
