import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { session, profile, logout, invalidInput, unauthorized } from '../auth.contract.js';

const base = '/api/v1/auth';
const credentials = { name: 'Contract User', email: 'contract@example.com', password: 'test-password-42' };
let database, disconnect, api, account;

before(async () => {
  database = await MongoMemoryServer.create();
  // Exercise the public error envelope and secure cookies against an isolated DB.
  Object.assign(process.env, {
    NODE_ENV: 'production', MONGODB_URI: database.getUri('auth_contract'),
    ACCESS_TOKEN_SECRET: randomBytes(48).toString('hex'),
    REFRESH_TOKEN_SECRET: randomBytes(48).toString('hex'),
    GROQ_API_KEY: 'test-only', COHERE_API_KEY: 'test-only', TAVILY_URL: '',
  });
  const { default: app } = await import('../src/app.js');
  const db = await import('../src/config/db.js');
  disconnect = db.disconnectDB;
  await db.connectDB();
  api = request(app);
  account = await api.post(base + '/register').send(credentials).expect(201);
});

after(async () => {
  try { await disconnect?.(); } finally { await database?.stop(); }
});

function check(response, schema) {
  assert.match(response.headers['content-type'], /^application\/json\b/);
  assert.equal(response.headers['cache-control'], 'no-store');
  return schema.parse(response.body);
}

function cookie(response) {
  const value = response.headers['set-cookie']?.find((item) => item.startsWith('refreshToken='));
  assert.ok(value, 'Missing refresh cookie');
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/v1/auth']) {
    assert.ok(value.split('; ').includes(flag), 'Missing cookie attribute ' + flag);
  }
  return value.split(';')[0];
}

async function login() {
  const { email, password } = credentials;
  return api.post(base + '/login').send({ email, password }).expect(200);
}

test('POST register returns the public session and a private refresh cookie', () => {
  check(account, session);
  assert.match(cookie(account), /^refreshToken=.+/);
});

test('POST login returns the same session shape and user identity', async () => {
  const response = await login();
  assert.deepEqual(check(response, session).data.user, account.body.data.user);
  assert.match(cookie(response), /^refreshToken=.+/);
});

test('GET me exposes only the public profile', async () => {
  const response = await api.get(base + '/me').auth(account.body.data.accessToken, { type: 'bearer' }).expect(200);
  assert.deepEqual(check(response, profile).data.user, account.body.data.user);
});

test('POST refresh rotates the cookie and returns a session', async () => {
  const previous = cookie(await login());
  const response = await api.post(base + '/refresh').set('Cookie', previous).expect(200);
  assert.deepEqual(check(response, session).data.user, account.body.data.user);
  assert.match(cookie(response), /^refreshToken=.+/);
  assert.notEqual(cookie(response), previous);
});

test('POST logout clears the cookie and returns empty data', async () => {
  const response = await api.post(base + '/logout').set('Cookie', cookie(await login())).expect(200);
  check(response, logout);
  assert.equal(cookie(response), 'refreshToken=');
});

test('GET me without a token returns a generic 401 without a stack trace', async () => {
  check(await api.get(base + '/me').expect(401), unauthorized);
});

test('POST register returns field errors for invalid input', async () => {
  const response = await api.post(base + '/register').send({}).expect(422);
  const { errors } = check(response, invalidInput);
  assert.deepEqual(new Set(errors.map(({ field }) => field)), new Set(['name', 'email', 'password']));
});
