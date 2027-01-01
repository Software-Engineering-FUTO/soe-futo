/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/items — see lib/dues-voting/http.ts (handleDuesItemsList). */
import { handleDuesItemsList } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesItemsList(request);
}
