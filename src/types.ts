import type { DB } from './db';
import type { JwtPayload } from './lib/jwt';

export type Bindings = {
	DB: D1Database;
	JWT_SECRET: string;
};

export type Variables = {
	db: DB;
	user: JwtPayload;
};

export type AppEnv = {
	Bindings: Bindings;
	Variables: Variables;
};
