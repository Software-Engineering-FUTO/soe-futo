/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/auth/me — see lib/auth/http.ts (handleMe). */
import { handleMe } from "@/lib/auth/http";

export async function GET(request: Request) {
  return handleMe(request);
}
