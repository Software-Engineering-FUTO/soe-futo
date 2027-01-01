/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/login — see lib/auth/http.ts (handleLogin). */
import { handleLogin } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleLogin(request);
}
