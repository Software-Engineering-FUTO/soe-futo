/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/signup — see lib/auth/http.ts (handleSignup). */
import { handleSignup } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleSignup(request);
}
