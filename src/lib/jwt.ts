import { sign, verify } from 'hono/jwt';

const ALG = 'HS256' as const;

export type JwtPayload = {
	sub: string;
	email: string;
	role: 'user' | 'admin';
	exp: number;
	iat: number;
};

const ACCESS_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

export async function signAccessToken(
	secret: string,
	user: { id: string; email: string; role: 'user' | 'admin' },
): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const payload: JwtPayload = {
		sub: user.id,
		email: user.email,
		role: user.role,
		iat: now,
		exp: now + ACCESS_TOKEN_TTL_SECONDS,
	};
	return sign(payload, secret, ALG);
}

export async function verifyAccessToken(secret: string, token: string): Promise<JwtPayload> {
	const decoded = (await verify(token, secret, ALG)) as unknown as JwtPayload;
	return decoded;
}
