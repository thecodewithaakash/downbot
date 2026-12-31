import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

const publish = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[2], ARGV[2], 'EX', 60)
  end
  return 0`;

export function conversationCache(url, load, prefix = 'downbot') {
  if (!url) return { list: load, changed() {}, close() {} };

  const client = new Redis(url, {
    enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 1000,
  });
  const name = prefix + '-refresh';
  const queue = new Queue(name, { connection: client });
  const connection = client.duplicate({
    enableOfflineQueue: true, maxRetriesPerRequest: null, commandTimeout: undefined,
  });
  const keys = id => [prefix + ':version:' + id, prefix + ':list:' + id];

  async function fill(id, version, background) {
    const rows = await load(id);
    // A concurrent create can invalidate a slow MongoDB read.
    try {
      await client.eval(publish, 2, ...keys(id), version, JSON.stringify([version, rows]));
    } catch (error) {
      if (background) throw error;
    }
    return rows;
  }

  const worker = new Worker(name, async ({ data: { id, version } }) => {
    if (await client.get(keys(id)[0]) === version) await fill(id, version, true);
  }, { connection });
  for (const resource of [client, connection, queue, worker]) {
    resource.on('error', () => console.warn('Conversation cache connection error'));
  }
  worker.on('failed', job => console.warn('Conversation refresh failed', job?.id));

  return {
    async list(id) {
      let version;
      try {
        const [revision, value] = keys(id);
        const [current, cached] = await client.mget(revision, value);
        if (current && cached) {
          const [tag, rows] = JSON.parse(cached);
          if (tag === current) return rows;
        }
        version = current || randomUUID();
        if (!current) await client.set(revision, version, 'EX', 300, 'NX');
      } catch {
        return load(id);
      }
      return fill(id, version, false);
    },
    async changed(id) {
      const version = randomUUID();
      const [revision, value] = keys(id);
      try {
        await client.multi().del(value).set(revision, version, 'EX', 300).exec();
        await queue.add('refresh', { id, version }, {
          attempts: 3, backoff: { type: 'exponential', delay: 250 },
          removeOnComplete: true, removeOnFail: 50,
        });
      } catch {
        console.warn('Refresh unavailable, conversation cache expires within 60 seconds');
      }
    },
    async close() {
      try {
        const offline = connection.status !== 'ready' || client.status !== 'ready';
        const closing = [worker.close(offline), queue.close()];
        if (offline) {
          connection.disconnect();
          client.disconnect();
        }
        await Promise.allSettled(closing);
      } finally {
        connection.disconnect();
        client.disconnect();
      }
    },
  };
}
