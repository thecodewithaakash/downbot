import { z } from 'zod';

// Independent wire contracts for the v1 auth client. Do not derive these from
// the server serializer: a breaking change must fail the provider tests.
const message = z.string().min(1);
const user = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{24}$/i),
  email: z.email(),
  name: z.string().min(1),
  createdAt: z.iso.datetime(),
});

const success = (fields) => z.strictObject({
  success: z.literal(true), message, data: z.strictObject(fields),
});

export const session = success({ user, accessToken: z.string().min(1) });
export const profile = success({ user });
export const logout = success({});
const failure = z.strictObject({
  success: z.literal(false), message, errors: z.array(z.strictObject({ field: message, message })),
});
export const unauthorized = failure.extend({ errors: z.tuple([]) });
export const invalidInput = failure.extend({ errors: failure.shape.errors.min(1) });
