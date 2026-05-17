import { zValidator } from '@hono/zod-validator';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { posts } from '../db/schema';
import { newId } from '../lib/ids';
import { requireAuth } from '../middleware/auth';
import type { AppEnv } from '../types';

const createPostSchema = z.object({
	title: z.string().min(1).max(200),
	content: z.string().min(1),
	published: z.boolean().optional(),
});

const updatePostSchema = z.object({
	title: z.string().min(1).max(200).optional(),
	content: z.string().min(1).optional(),
	published: z.boolean().optional(),
});

export const postsRouter = new Hono<AppEnv>();

postsRouter.get('/', async (c) => {
	const db = c.get('db');
	const list = await db
		.select()
		.from(posts)
		.where(eq(posts.published, true))
		.orderBy(desc(posts.createdAt))
		.limit(50);
	return c.json({ posts: list });
});

postsRouter.get('/:id', async (c) => {
	const db = c.get('db');
	const id = c.req.param('id');
	const post = await db.query.posts.findFirst({ where: eq(posts.id, id) });
	if (!post) throw new HTTPException(404, { message: 'Post not found' });
	return c.json({ post });
});

postsRouter.use('*', requireAuth);

postsRouter.post('/', zValidator('json', createPostSchema), async (c) => {
	const auth = c.get('user');
	const db = c.get('db');
	const body = c.req.valid('json');
	const id = newId('pst');

	await db.insert(posts).values({
		id,
		userId: auth.sub,
		title: body.title,
		content: body.content,
		published: body.published ?? false,
	});

	const created = await db.query.posts.findFirst({ where: eq(posts.id, id) });
	return c.json({ post: created }, 201);
});

postsRouter.patch('/:id', zValidator('json', updatePostSchema), async (c) => {
	const auth = c.get('user');
	const db = c.get('db');
	const id = c.req.param('id');
	const patch = c.req.valid('json');

	const existing = await db.query.posts.findFirst({ where: eq(posts.id, id) });
	if (!existing) throw new HTTPException(404, { message: 'Post not found' });
	if (existing.userId !== auth.sub && auth.role !== 'admin') {
		throw new HTTPException(403, { message: 'Forbidden' });
	}

	await db
		.update(posts)
		.set({ ...patch, updatedAt: new Date() })
		.where(eq(posts.id, id));

	const updated = await db.query.posts.findFirst({ where: eq(posts.id, id) });
	return c.json({ post: updated });
});

postsRouter.delete('/:id', async (c) => {
	const auth = c.get('user');
	const db = c.get('db');
	const id = c.req.param('id');

	const existing = await db.query.posts.findFirst({ where: eq(posts.id, id) });
	if (!existing) throw new HTTPException(404, { message: 'Post not found' });
	if (existing.userId !== auth.sub && auth.role !== 'admin') {
		throw new HTTPException(403, { message: 'Forbidden' });
	}

	await db.delete(posts).where(and(eq(posts.id, id)));
	return c.json({ message: 'Deleted' });
});
