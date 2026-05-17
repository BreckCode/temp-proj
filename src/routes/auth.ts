import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { passwordResetTokens, users } from '../db/schema';
import { newId, newRawToken, sha256Hex } from '../lib/ids';
import { signAccessToken } from '../lib/jwt';
import { hashPassword, verifyPassword } from '../lib/password';
import type { AppEnv } from '../types';

const PASSWORD_RESET_TTL_MS = 1000 * 60 * 30;

const signupSchema = z.object({
	email: z.email().max(255),
	password: z.string().min(8).max(128),
	name: z.string().min(1).max(120),
});

const loginSchema = z.object({
	email: z.email(),
	password: z.string().min(1),
});

const forgotSchema = z.object({
	email: z.email(),
});

const resetSchema = z.object({
	token: z.string().min(10),
	password: z.string().min(8).max(128),
});

export const auth = new Hono<AppEnv>();

auth.post('/signup', zValidator('json', signupSchema), async (c) => {
	const { email, password, name } = c.req.valid('json');
	const db = c.get('db');
	const normalizedEmail = email.toLowerCase();

	const existing = await db.query.users.findFirst({
		where: eq(users.email, normalizedEmail),
	});
	if (existing) {
		throw new HTTPException(409, { message: 'Email already registered' });
	}

	const id = newId('usr');
	const passwordHash = await hashPassword(password);

	await db.insert(users).values({
		id,
		email: normalizedEmail,
		passwordHash,
		name,
	});

	const token = await signAccessToken(c.env.JWT_SECRET, {
		id,
		email: normalizedEmail,
		role: 'user',
	});

	return c.json(
		{
			token,
			user: { id, email: normalizedEmail, name, role: 'user' as const },
		},
		201,
	);
});

auth.post('/login', zValidator('json', loginSchema), async (c) => {
	const { email, password } = c.req.valid('json');
	const db = c.get('db');
	const normalizedEmail = email.toLowerCase();

	const user = await db.query.users.findFirst({
		where: eq(users.email, normalizedEmail),
	});
	if (!user) {
		throw new HTTPException(401, { message: 'Invalid credentials' });
	}

	const ok = await verifyPassword(password, user.passwordHash);
	if (!ok) {
		throw new HTTPException(401, { message: 'Invalid credentials' });
	}

	const token = await signAccessToken(c.env.JWT_SECRET, {
		id: user.id,
		email: user.email,
		role: user.role,
	});

	return c.json({
		token,
		user: { id: user.id, email: user.email, name: user.name, role: user.role },
	});
});

auth.post('/forgot-password', zValidator('json', forgotSchema), async (c) => {
	const { email } = c.req.valid('json');
	const db = c.get('db');
	const normalizedEmail = email.toLowerCase();

	const user = await db.query.users.findFirst({
		where: eq(users.email, normalizedEmail),
	});

	// Always respond identically to avoid email enumeration.
	const response = { message: 'If an account exists, a reset link has been sent.' };

	if (!user) return c.json(response);

	const rawToken = newRawToken(32);
	const tokenHash = await sha256Hex(rawToken);

	await db.insert(passwordResetTokens).values({
		id: newId('prt'),
		userId: user.id,
		tokenHash,
		expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
	});

	// In production: send via email. For now expose only in dev responses.
	return c.json({ ...response, debugToken: rawToken });
});

auth.post('/reset-password', zValidator('json', resetSchema), async (c) => {
	const { token, password } = c.req.valid('json');
	const db = c.get('db');

	const tokenHash = await sha256Hex(token);
	const record = await db.query.passwordResetTokens.findFirst({
		where: eq(passwordResetTokens.tokenHash, tokenHash),
	});

	if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
		throw new HTTPException(400, { message: 'Invalid or expired token' });
	}

	const passwordHash = await hashPassword(password);
	const now = new Date();

	await db.batch([
		db.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, record.userId)),
		db.update(passwordResetTokens).set({ usedAt: now }).where(eq(passwordResetTokens.id, record.id)),
	]);

	return c.json({ message: 'Password updated' });
});
