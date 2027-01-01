/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/logout — see lib/auth/http.ts (handleLogout). */
import { handleLogout } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleLogout(request);
}
