import assert from "node:assert/strict";
import test from "node:test";

import {
  AuthenticationRequiredError,
  getAuthenticatedUserId,
} from "./authenticated-user.ts";

function authClient({ user = null, error = null } = {}) {
  return {
    auth: {
      async getUser() {
        return { data: { user }, error };
      },
    },
  };
}

test("returns the user ID verified by Supabase", async () => {
  const userId = await getAuthenticatedUserId(
    authClient({ user: { id: "user-1" } })
  );

  assert.equal(userId, "user-1");
});

test("rejects a request without an authenticated user", async () => {
  await assert.rejects(
    () => getAuthenticatedUserId(authClient()),
    AuthenticationRequiredError
  );
});

test("rejects a Supabase authentication error", async () => {
  await assert.rejects(
    () =>
      getAuthenticatedUserId(
        authClient({ error: new Error("invalid session") })
      ),
    (error) => {
      assert.ok(error instanceof AuthenticationRequiredError);
      assert.equal(error.status, 401);
      return true;
    }
  );
});

test("rejects an empty authenticated user ID", async () => {
  await assert.rejects(
    () => getAuthenticatedUserId(authClient({ user: { id: "   " } })),
    AuthenticationRequiredError
  );
});
