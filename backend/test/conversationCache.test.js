import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import Redis from 'ioredis';
import { conversationCache } from '../src/services/conversationCache.js';

const url = process.env.TEST_REDIS_URL;
const integration = url ? test : test.skip;

test('without Redis every request reads the database', async () => {
  let reads = 0;
  const cache = conversationCache('', async () => ++reads);
  await cache.list('a');
  await cache.changed('a');
  assert.equal(await cache.list('a'), 2);
});

async function setup(t, load) {
  const prefix = randomUUID();
  const observer = new Redis(url);
  const cache = conversationCache(url, load, prefix);
  t.after(async () => {
    await cache.close();
    observer.disconnect();
  });
  await observer.ping();
  return { cache, observer, key: prefix + ':list:a' };
}

integration('cache hits avoid repeated reads and isolate owners', async t => {
  let reads = 0;
  const { cache, observer, key } = await setup(t, async id => [id, ++reads]);
  assert.deepEqual(await cache.list('a'), ['a', 1]);
  assert.deepEqual(await cache.list('b'), ['b', 2]);
  assert.deepEqual(await cache.list('a'), ['a', 1]);
  assert.ok(await observer.ttl(key) > 0);
});

integration('BullMQ retries a failed refresh and warms the invalidated list', async t => {
  let reads = 0;
  const { cache, observer, key } = await setup(t, async () => {
    if (++reads === 2) throw new Error('temporary database failure');
    return [reads];
  });
  await cache.list('a');
  await cache.changed('a');
  for (let i = 0; i < 100 && !(await observer.exists(key)); i++) await delay(50);
  assert.equal(await observer.exists(key), 1);
  assert.deepEqual(await cache.list('a'), [3]);
  assert.equal(reads, 3);
});

integration('a stale read cannot overwrite the refreshed list', async t => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  let reads = 0;
  const { cache } = await setup(t, async () => {
    started.resolve();
    return ++reads === 1 ? pending.promise : ['new'];
  });
  const stale = cache.list('a');
  await started.promise;
  await cache.changed('a');
  await cache.list('a');
  pending.resolve(['old']);
  await stale;
  assert.deepEqual(await cache.list('a'), ['new']);
});
