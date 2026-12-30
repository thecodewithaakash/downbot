# Downbot

**Backend case study · Node.js · Express · MongoDB · LangChain**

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

I ran 19 frontend tests with Vitest and React Testing Library covering stream parsing, session refresh, and chat rendering. The next backend test I would add is a two-account check that attempts to load another user's thread and verifies that no message content is returned.

---

[Portfolio](https://github.com/thecodewithaakash) · Public engineering write-up only. Source code is private.