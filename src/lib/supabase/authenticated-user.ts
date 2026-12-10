type AuthenticatedUser = {
  id: string;
};

type SupabaseAuthClient = {
  auth: {
    getUser: () => Promise<{
      data: { user: AuthenticatedUser | null };
      error: unknown;
    }>;
  };
};

export class AuthenticationRequiredError extends Error {
  readonly status = 401;

  constructor() {
    super("Authentication required");
    this.name = "AuthenticationRequiredError";
  }
}

export async function getAuthenticatedUserId(
  client: SupabaseAuthClient
): Promise<string> {
  const { data, error } = await client.auth.getUser();
  const userId = data.user?.id?.trim();

  if (error || !userId) {
    throw new AuthenticationRequiredError();
  }

  return userId;
}
