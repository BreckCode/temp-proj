# Building a Cloudflare Worker Backend — Steps

A talking-script outline. Each step lists what to do / what to mention.

---

## 1. Create the Worker project

```bash
npm create cloudflare@latest temp-proj
```

- Pick: **Hello World example → Worker only → TypeScript → No git → No deploy**
- Generated files to mention: `src/index.ts`, `wrangler.jsonc`, `tsconfig.json`, `package.json`, `worker-configuration.d.ts`, `test/index.spec.ts`

---

## 2. Enable Node.js compatibility

In `wrangler.jsonc`:

```jsonc
"compatibility_flags": ["nodejs_compat"]
```

---

## 3. Install dependencies

```bash
npm install hono drizzle-orm bcryptjs zod @hono/zod-validator
npm install -D drizzle-kit @types/bcryptjs
```

What each one is for:

- **hono** — web framework (router, middleware, JSON, JWT helpers)
- **drizzle-orm** — typed SQL ORM for D1
- **drizzle-kit** — generates migration SQL from schema
- **bcryptjs** — password hashing (pure JS — native `bcrypt` won't run in workerd)
- **zod** — request body validation
- **@hono/zod-validator** — Hono middleware to wire zod into routes

---

## 4. Folder structure

```
src/
  index.ts              # Hono app entry
  types.ts              # Bindings + Variables types
  db/
    schema.ts           # Drizzle tables
    index.ts            # createDb helper
  lib/
    password.ts         # bcrypt hash + verify
    jwt.ts              # sign + verify JWT
    ids.ts              # uuid, random token, sha256
  middleware/
    db.ts               # attach Drizzle DB to ctx
    auth.ts             # Bearer JWT + role check
  routes/
    auth.ts             # signup, login, forgot, reset
    users.ts            # /me
    posts.ts            # CRUD example
drizzle/                # generated migrations
drizzle.config.ts
```

---

## 5. Define Drizzle schemas — `src/db/schema.ts`

Three tables to walk through:

- **users** — `id`, `email` (unique index), `password_hash`, `name`, `role` (`user` | `admin`), `created_at`, `updated_at`
- **password_reset_tokens** — `id`, `user_id` (FK + cascade), `token_hash`, `expires_at`, `used_at`, `created_at`
- **posts** — `id`, `user_id` (FK + cascade), `title`, `content`, `published`, timestamps

Things to mention:

- Use `sqliteTable` (D1 is SQLite)
- IDs are `text` (we generate `prefix_uuid`)
- Timestamps stored as `integer({ mode: 'timestamp' })`, default `unixepoch()`
- Export inferred types: `User`, `NewUser`, `Post`, etc.

---

## 6. DB helper — `src/db/index.ts`

```ts
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export function createDb(d1: D1Database) {
	return drizzle(d1, { schema });
}
```

Mention: passing `schema` enables `db.query.users.findFirst(...)` style queries.

---

## 7. App-wide types — `src/types.ts`

```ts
export type Bindings = { DB: D1Database; JWT_SECRET: string };
export type Variables = { db: DB; user: JwtPayload };
export type AppEnv = { Bindings; Variables };
```

Mention: every `new Hono<AppEnv>()` gets typed `c.env` and `c.get`.

---

## 8. Helper libs

### `src/lib/password.ts`

- `hashPassword(plain)` — `bcrypt.hash(plain, 10)`
- `verifyPassword(plain, hash)` — `bcrypt.compare`

### `src/lib/jwt.ts`

- Uses `hono/jwt` `sign` / `verify`, algorithm `HS256`
- Payload: `{ sub, email, role, iat, exp }`
- TTL: 7 days

### `src/lib/ids.ts`

- `newId(prefix)` → `prefix_<uuid>` via `crypto.randomUUID()`
- `newRawToken(32)` → hex random bytes for reset tokens
- `sha256Hex(input)` → for hashing the reset token before storage

Mention: we store **hash** of reset token, not the raw one.

---

## 9. Middleware

### `src/middleware/db.ts`

- Creates Drizzle client per request, puts it in `c.set('db', ...)`

### `src/middleware/auth.ts`

- `requireAuth` — reads `Authorization: Bearer <token>`, verifies JWT, sets `c.set('user', payload)`, throws `HTTPException(401)` on failure
- `requireRole('admin', ...)` — checks `c.get('user').role`

---

## 10. Auth routes — `src/routes/auth.ts`

Four endpoints, all `POST`:

| Route              | What it does                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/signup`          | zod validate → check email exists → hash password → insert user → return JWT + user                                                                                                  |
| `/login`           | zod validate → find user → `bcrypt.compare` → return JWT + user                                                                                                                      |
| `/forgot-password` | always returns same message (no email enumeration) → if user exists, store **sha256(token)** with 30 min expiry → return raw token as `debugToken` (replace with email send in prod) |
| `/reset-password`  | hash incoming token → find row → check `usedAt` null + not expired → update password + mark token used in a single `db.batch([...])`                                                 |

Mention:

- zod validators via `zValidator('json', schema)`
- Emails are lowercased before insert/lookup
- 401s use Hono's `HTTPException`

---

## 11. User routes — `src/routes/users.ts`

- `usersRouter.use('*', requireAuth)` — all routes protected
- `GET /me` — return current user (no password hash)
- `PATCH /me` — update name

---

## 12. Posts routes — `src/routes/posts.ts`

Public:

- `GET /posts` — published only, latest 50
- `GET /posts/:id`

Then `use('*', requireAuth)` — everything after is protected:

- `POST /posts`
- `PATCH /posts/:id` — owner OR admin
- `DELETE /posts/:id` — owner OR admin

Mention: ownership check + `auth.role === 'admin'` bypass.

---

## 13. Main app — `src/index.ts`

```ts
const app = new Hono<AppEnv>();

app.use('*', logger());
app.use('*', cors());
app.use('*', withDb);

app.get('/', ...); app.get('/health', ...);
app.route('/auth', auth);
app.route('/users', usersRouter);
app.route('/posts', postsRouter);

app.onError(...);   // HTTPException → JSON
app.notFound(...);  // 404 JSON

export default app;
```

---

## 14. Drizzle config — `drizzle.config.ts`

```ts
export default {
	schema: './src/db/schema.ts',
	out: './drizzle',
	dialect: 'sqlite',
	driver: 'd1-http',
} satisfies Config;
```

Generate migration:

```bash
npx drizzle-kit generate --name init
```

Mention: produces `drizzle/0000_init.sql` — committed to repo.

---

## 15. Wrangler config — `wrangler.jsonc`

Add:

```jsonc
"d1_databases": [{
  "binding": "DB",
  "database_name": "temp-proj-db",
  "database_id": "<from wrangler d1 create>",
  "migrations_dir": "drizzle"
}],
"vars": { "JWT_SECRET": "dev-secret-change-me" }
```

Mention: `binding: "DB"` is how it shows up on `env.DB` in code.

---

## 16. Create the D1 database

```bash
npx wrangler d1 create temp-proj-db
```

- Copy the printed `database_id` into `wrangler.jsonc`

---

## 17. Run migrations

Local (Miniflare-backed SQLite):

```bash
npx wrangler d1 migrations apply temp-proj-db --local
```

Remote (real Cloudflare D1):

```bash
npx wrangler d1 migrations apply temp-proj-db --remote
```

---

## 18. Secrets for production

```bash
npx wrangler secret put JWT_SECRET
```

Mention: `vars` in `wrangler.jsonc` is for dev only — never commit real secrets.

---

## 19. package.json scripts

```json
"dev":              "wrangler dev",
"deploy":           "wrangler deploy",
"typecheck":        "tsc --noEmit",
"db:generate":      "drizzle-kit generate",
"db:migrate:local": "wrangler d1 migrations apply temp-proj-db --local",
"db:migrate:remote":"wrangler d1 migrations apply temp-proj-db --remote",
"cf-typegen":       "wrangler types"
```

---

## 20. Run + test

```bash
npm run dev
```

Curl flow to demo:

```bash
# signup
curl -X POST localhost:8787/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"a@b.com","password":"password123","name":"Ankit"}'

# login
curl -X POST localhost:8787/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"a@b.com","password":"password123"}'

# me (use token from above)
curl localhost:8787/users/me -H 'authorization: Bearer <TOKEN>'

# forgot → grab debugToken from response
curl -X POST localhost:8787/auth/forgot-password \
  -H 'content-type: application/json' \
  -d '{"email":"a@b.com"}'

# reset
curl -X POST localhost:8787/auth/reset-password \
  -H 'content-type: application/json' \
  -d '{"token":"<DEBUG_TOKEN>","password":"newpass123"}'

# create post
curl -X POST localhost:8787/posts \
  -H 'authorization: Bearer <TOKEN>' \
  -H 'content-type: application/json' \
  -d '{"title":"hi","content":"hello","published":true}'
```

---

## 21. Deploy

```bash
npm run deploy
```

Mention: D1 binding, secrets, migrations must be set up on the remote first.

---

## Talking-point cheatsheet

- **Why Hono** — small, fast, Workers-native, great TS inference
- **Why Drizzle** — SQL-first, no codegen runtime, typed `.query` API
- **Why D1** — SQLite on Cloudflare's edge, free tier, native binding
- **Why bcryptjs not bcrypt** — workerd has no native node-gyp addons
- **Why hash the reset token** — DB leak shouldn't give attackers usable tokens
- **Why same response on forgot-password** — prevents email enumeration
- **Why `db.batch`** — atomic update of user + token in one round-trip
- **Why JWT in Authorization header** — stateless, no session table needed
