# Downbot

**Backend application · Node.js · Express · MongoDB · LangChain**

Downbot lets a signed-in user start a chat, watch the answer arrive, and reopen the conversation later. The design separates two kinds of state. MongoDB holds conversation history, while the browser tracks the reply still arriving over the network.

## From prompt to reply

1. Express authenticates the session and validates the message. The client can supply a conversation ID to continue an existing thread.
2. A LangChain agent streams the reply and can retrieve or update context for the signed-in user. Express sends successive text chunks as Server-Sent Events over the open HTTP response.
3. Redux Toolkit tracks the partial reply separately from completed messages. The UI can show progress without adding a new message for every chunk.

I chose SSE because the response flows in one direction after the user submits a prompt. This keeps the request and the streamed reply together. The client still needs to handle network reads that split an event across chunks.

## API and access control

All three endpoints require authentication. Refresh tokens rotate when sessions renew. Conversation reads also check ownership because a valid session alone does not establish access to a particular thread.

| Endpoint | Responsibility |
| --- | --- |
| POST /api/v1/conversation | Submit a message and stream the reply |
| GET /api/v1/conversation | List the signed-in user's conversations |
| GET /api/v1/conversation/messages/:conversationId | Retrieve the owner's message history |

## Index design

The sidebar needs a user's most recent threads first. The conversation index starts with the user and sorts by the last message in descending order. Opening a thread reverses the reading direction. The message index starts with the conversation ID and sorts by creation time in ascending order.

## Session rotation

When two requests try to renew the same session, only one should succeed. The backend test suite exercises concurrent refresh attempts, replay of a consumed token, and logout from an older session after a new login.

## Verification

The frontend suite covers stream parsing, session refresh and chat rendering. Backend tests exercise authentication, token rotation, data access and the HTTP contracts below.

### API contract testing

Run `node --test backend/test/auth.contract.test.js` from the repository root, or use `npm test` to include the full suite. The [Supertest suite](backend/test/auth.contract.test.js) uses an isolated MongoDB instance with production response settings and placeholder provider keys. It does not call live AI services.

The [Zod contracts](backend/auth.contract.js) describe the v1 client’s expected JSON independently of the server serializers. The tests verify HTTP status codes, JSON content type, cache policy and refresh cookie attributes alongside the following response shapes.

| Endpoint under /api/v1/auth | Expected result |
| --- | --- |
| POST /register | 201 session or 422 field errors |
| POST /login | 200 session |
| GET /me | 200 public profile or 401 without private diagnostics |
| POST /refresh | 200 session with a rotated cookie |
| POST /logout | 200 empty data object and cleared cookie |

Strict schemas reject missing fields, incompatible types and unexpected properties such as password hashes. Review any schema change against the frontend before updating these contracts.

## Run locally

Use Node.js 22.22 or newer, npm and a running MongoDB instance.

1. Run `npm ci` from the repository root.
2. Copy `backend/.env.example` to `backend/.env`. Set two different JWT secrets. Generate each separately with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`.
3. Set the Groq key for conversation titles and the Cohere key for chat. Leave the Tavily URL blank unless you want web search. Keep the API on port 3000 to match the Vite proxy.
4. Run `npm run dev` and open http://127.0.0.1:5173.

Run `npm test` for the backend and frontend suites. Tests use a temporary MongoDB instance and require no provider keys. On first use, MongoDB Memory Server may download a MongoDB binary. Run `npm run build` to build the web client.

## Authentication

Protected routes verify the access token and load the current account. The profile endpoint returns only the public ID, name, email and creation time. A deleted account cannot use an unexpired access token.

[Portfolio](https://github.com/thecodewithaakash)

### Redis caching and BullMQ

Set `REDIS_URL=redis://127.0.0.1:6379` in backend/.env to enable the in-process worker and per-user conversation list cache. Use a private Redis 7+ instance with noeviction and enough memory for queues. Leave the variable empty for MongoDB-only operation.

GET lists use a 60-second TTL. Creating a conversation invalidates its owner's list and enqueues a refresh with three attempts and exponential backoff. Job data contains only the owner ID and revision. A revision check prevents an older read from replacing newer results. Redis stores conversation metadata including titles. Message bodies and authentication tokens are excluded. If Redis is unreachable, reads fall back to MongoDB. A missed invalidation can leave a stale list for up to 60 seconds after recovery.

For the full test suite set `TEST_REDIS_URL` to a disposable Redis instance and run `npm test`. Integration tests use unique queue names and leave queue metadata in that instance. Without this variable the Redis integration tests are skipped.
