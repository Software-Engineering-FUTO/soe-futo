/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/dues/items/create — see lib/dues-voting/http.ts (handleDuesItemCreate). */
import { handleDuesItemCreate } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleDuesItemCreate(request);
}
