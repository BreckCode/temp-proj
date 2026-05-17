import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { verifyAccessToken } from '../lib/jwt';
import type { AppEnv } from '../types';

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
	const header = c.req.header('Authorization');
	if (!header || !header.toLowerCase().startsWith('bearer ')) {
		throw new HTTPException(401, { message: 'Missing bearer token' });
	}
	const token = header.slice(7).trim();
	try {
		const payload = await verifyAccessToken(c.env.JWT_SECRET, token);
		c.set('user', payload);
	} catch {
		throw new HTTPException(401, { message: 'Invalid or expired token' });
	}
	await next();
});

export function requireRole(...roles: Array<'user' | 'admin'>) {
	return createMiddleware<AppEnv>(async (c, next) => {
		const user = c.get('user');
		if (!user || !roles.includes(user.role)) {
			throw new HTTPException(403, { message: 'Forbidden' });
		}
		await next();
	});
}
