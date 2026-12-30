import { MongoClient, type ClientSession, type Db } from 'mongodb';

export const collections = [
  'users', 'sessions', 'invitations', 'limits', 'contacts', 'relationships', 'welcomes',
  'services', 'events', 'months', 'submissions', 'imports', 'rules', 'deliveries',
  'audit', 'replays', 'settings', 'deletions', 'tasks', 'push_subscriptions',
] as const;

export type CollectionName = (typeof collections)[number];
export type State = Record<CollectionName, Record<string, any>>;

export interface Store {
  client: MongoClient;
  db: Db;
  read<T>(operation: (state: State) => T | Promise<T>, scope?: readonly CollectionName[]): Promise<T>;
  transaction<T>(operation: (state: State) => T | Promise<T>, scope?: readonly CollectionName[]): Promise<T>;
  close(): Promise<void>;
  ping(): Promise<void>;
}

interface MongoGlobalCache {
  client?: MongoClient;
  url?: string;
  indexed?: boolean;
  mutex?: Promise<void>;
}

const globalForMongo = globalThis as typeof globalThis & { __mciMongo?: MongoGlobalCache };

export function emptyState(): State {
  return Object.fromEntries(collections.map(name => [name, Object.create(null)])) as State;
}

function resolveMongoUrl(url?: string) {
  const resolved = url || process.env.MONGODB_URI;
  if (!resolved) throw new Error('MONGODB_URI em falta.');
  return resolved;
}

function resolveDbName(url: string) {
  if (process.env.MONGODB_DB) return process.env.MONGODB_DB;
  try {
    const pathname = new URL(url).pathname.replace(/^\//, '').trim();
    if (pathname) return pathname;
  } catch {
    // ignore malformed URI pathname parsing
  }
  return 'mci_porto';
}

export async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true, sparse: true }),
    db.collection('services').createIndex({ date: 1, order: 1 }),
    db.collection('events').createIndex({ date: 1 }),
    db.collection('contacts').createIndex({ status: 1, name: 1 }),
    db.collection('deliveries').createIndex({ recipient: 1, status: 1, channel: 1 }),
    db.collection('audit').createIndex({ at: -1 }),
    db.collection('submissions').createIndex({ start: 1, number: -1 }),
    db.collection('push_subscriptions').createIndex({ userId: 1 }),
    db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {}),
    db.collection('invitations').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {}),
    db.collection('limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {}),
  ]);
}

function withExpiryField(collection: CollectionName, data: any) {
  if ((collection === 'sessions' || collection === 'invitations' || collection === 'limits') && typeof data?.expires === 'number') {
    return { ...data, expiresAt: new Date(data.expires) };
  }
  return data;
}

function isTransactionUnsupportedError(error: any): boolean {
  const msg = String(error?.message || '');
  return error?.code === 20
    || error?.codeName === 'IllegalOperation'
    || msg.includes('Transaction numbers are only allowed on a replica set member or mongos')
    || msg.includes('Sessions are not supported');
}

async function loadState(db: Db, scope: readonly CollectionName[], session?: ClientSession) {
  const opts = session ? { session } : undefined;
  const state = emptyState();
  const originals = emptyState();

  await Promise.all(
    scope.map(async name => {
      const docs = await db.collection(name).find({}, opts).toArray();
      for (const doc of docs) {
        const { _id, expiresAt, ...data } = doc as any;
        const id = String(_id);
        state[name][id] = data;
        originals[name][id] = JSON.stringify(data);
      }
    }),
  );

  return { state, originals };
}

async function applyUnitOfWork<T>(
  db: Db,
  operation: (state: State) => T | Promise<T>,
  scope: readonly CollectionName[],
  session?: ClientSession,
): Promise<T> {
  const opts = session ? { session } : undefined;
  const { state, originals } = await loadState(db, scope, session);
  const value = await operation(state);

  const writes = scope.map(async name => {
    const col = db.collection<any>(name);
    const deleteIds: string[] = [];
    const ops: any[] = [];

    for (const id of Object.keys(originals[name])) {
      if (!Object.hasOwn(state[name], id)) deleteIds.push(id);
    }
    for (const [id, data] of Object.entries(state[name])) {
      if (originals[name][id] !== JSON.stringify(data)) {
        ops.push({
          replaceOne: {
            filter: { _id: id },
            replacement: { _id: id, ...withExpiryField(name, data) },
            upsert: true,
          },
        });
      }
    }
    if (deleteIds.length) {
      ops.push({ deleteMany: { filter: { _id: { $in: deleteIds } } } });
    }
    if (ops.length) {
      await col.bulkWrite(ops, opts);
    }
  });

  await Promise.all(writes);
  return value;
}

export function database(url?: string): Store {
  const mongoUrl = resolveMongoUrl(url);
  const dbName = resolveDbName(mongoUrl);
  const cache = (globalForMongo.__mciMongo ??= {});

  let client: MongoClient;
  if (!url && cache.client && cache.url === mongoUrl) {
    client = cache.client;
  } else {
    client = new MongoClient(mongoUrl, {
      maxPoolSize: 24,
      serverSelectionTimeoutMS: 5000,
    });
    if (!url) {
      cache.client = client;
      cache.url = mongoUrl;
      cache.indexed = false;
    }
  }

  const db = client.db(dbName);
  let readyPromise: Promise<void> | undefined;

  async function ensureReady() {
    if (!readyPromise) {
      readyPromise = (async () => {
        await client.connect();
        if (!url && !cache.indexed) {
          await ensureIndexes(db);
          cache.indexed = true;
        }
      })().catch(error => {
        readyPromise = undefined;
        throw error;
      });
    }
    await readyPromise;
  }

  // Serialize write transactions so standalone MongoDB stays consistent too
  async function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = cache.mutex ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>(resolve => { release = resolve; });
    cache.mutex = prev.then(() => next, () => next);
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }

  return {
    client,
    db,
    async ping() {
      await ensureReady();
      await db.command({ ping: 1 });
    },
    async close() {
      await client.close();
      if (!url && cache.client === client) {
        cache.client = undefined;
        cache.indexed = false;
      }
    },
    async read<T>(operation: (state: State) => T | Promise<T>, scope: readonly CollectionName[] = collections): Promise<T> {
      await ensureReady();
      const { state } = await loadState(db, scope);
      return await operation(state);
    },
    async transaction<T>(operation: (state: State) => T | Promise<T>, scope: readonly CollectionName[] = collections): Promise<T> {
      await ensureReady();
      return withLocalLock(async () => {
        const session = client.startSession();
        try {
          try {
            let result!: T;
            await session.withTransaction(async () => {
              result = await applyUnitOfWork(db, operation, scope, session);
            });
            return result;
          } catch (error) {
            if (isTransactionUnsupportedError(error)) {
              return await applyUnitOfWork(db, operation, scope);
            }
            throw error;
          }
        } finally {
          await session.endSession();
        }
      });
    },
  };
}
