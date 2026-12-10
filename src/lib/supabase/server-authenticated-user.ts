import {
  getAuthenticatedUserId,
} from "./authenticated-user";
import { createClient } from "./server";

export async function getServerAuthenticatedUserId(): Promise<string> {
  const supabase = await createClient();
  return getAuthenticatedUserId(supabase);
}
