import pg from 'pg'

// PostgreSQL returns double precision as numbers already; nothing here needs int8.
export type Db = pg.Pool

/** Each entry runs once, in order. Never edit one that has been released: add a new one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE CHECK (email = lower(email)),
    name text NOT NULL,
    password_hash text NOT NULL,
    units text NOT NULL DEFAULT 'km' CHECK (units IN ('km', 'mi')),
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  CREATE TABLE routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    segments jsonb NOT NULL,
    preview jsonb NOT NULL,
    waypoints jsonb NOT NULL DEFAULT '[]',
    distance_m double precision NOT NULL,
    ascent_m double precision,
    descent_m double precision,
    min_ele_m double precision,
    max_ele_m double precision,
    point_count integer NOT NULL,
    bbox jsonb NOT NULL,
    source_filename text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX routes_user ON routes (user_id, created_at DESC);
  `,
  `
  CREATE TABLE password_resets (
    token_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  `,
]

export function connect(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 })
  // Without a listener, a dropped idle connection would stop the whole server.
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message))
  return pool
}

export async function transaction<T>(db: Db, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function migrate(db: Db): Promise<void> {
  await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(728340)')
    await client.query('CREATE TABLE IF NOT EXISTS migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    const { rows } = await client.query<{ version: number }>('SELECT coalesce(max(version), 0) AS version FROM migrations')
    for (let i = rows[0]!.version; i < MIGRATIONS.length; i++) {
      await client.query(MIGRATIONS[i]!)
      await client.query('INSERT INTO migrations (version) VALUES ($1)', [i + 1])
    }
  })
}
