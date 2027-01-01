/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/receipt — see lib/dues-voting/http.ts (handleDuesReceiptGet). */
import { handleDuesReceiptGet } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesReceiptGet(request);
}
