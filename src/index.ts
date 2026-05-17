import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { withDb } from './middleware/db';
import { auth } from './routes/auth';
import { postsRouter } from './routes/posts';
import { usersRouter } from './routes/users';
import type { AppEnv } from './types';

const app = new Hono<AppEnv>();

app.use('*', logger());
app.use('*', cors());
app.use('*', withDb);

app.get('/', (c) => c.json({ name: 'temp-proj', status: 'ok' }));
app.get('/health', (c) => c.json({ status: 'ok' }));

app.route('/auth', auth);
app.route('/users', usersRouter);
app.route('/posts', postsRouter);

app.onError((err, c) => {
	if (err instanceof HTTPException) {
		return c.json({ error: err.message }, err.status);
	}
	console.error(err);
	return c.json({ error: 'Internal server error' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

export default app;
