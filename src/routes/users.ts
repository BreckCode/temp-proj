import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { users } from '../db/schema';
import { requireAuth } from '../middleware/auth';
import type { AppEnv } from '../types';

const updateProfileSchema = z.object({
	name: z.string().min(1).max(120).optional(),
});

export const usersRouter = new Hono<AppEnv>();

usersRouter.use('*', requireAuth);

usersRouter.get('/me', async (c) => {
	const auth = c.get('user');
	const db = c.get('db');
	const user = await db.query.users.findFirst({
		where: eq(users.id, auth.sub),
		columns: { id: true, email: true, name: true, role: true, createdAt: true },
	});
	if (!user) throw new HTTPException(404, { message: 'User not found' });
	return c.json({ user });
});

usersRouter.patch('/me', zValidator('json', updateProfileSchema), async (c) => {
	const auth = c.get('user');
	const db = c.get('db');
	const patch = c.req.valid('json');

	if (Object.keys(patch).length === 0) {
		return c.json({ message: 'No changes' });
	}

	await db
		.update(users)
		.set({ ...patch, updatedAt: new Date() })
		.where(eq(users.id, auth.sub));

	return c.json({ message: 'Updated' });
});
