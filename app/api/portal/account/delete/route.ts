/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/account/delete — right-to-delete; see lib/notifications/http.ts + lib/account/delete.ts. Fail-closed 503 until wired. */
import { handleAccountDelete } from "@/lib/notifications/http";

export async function POST(request: Request) {
  return handleAccountDelete(request);
}
