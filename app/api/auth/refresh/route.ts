/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/refresh — see lib/auth/http.ts (handleRefresh). */
import { handleRefresh } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleRefresh(request);
}
