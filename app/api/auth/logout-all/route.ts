/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/logout-all — see lib/auth/http.ts (handleLogoutAll). */
import { handleLogoutAll } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleLogoutAll(request);
}
