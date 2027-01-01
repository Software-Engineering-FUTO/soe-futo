/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/payments/pending — see lib/dues-voting/http.ts (handleDuesPendingList). */
import { handleDuesPendingList } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesPendingList(request);
}
