/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET /api/portal/dues/receipts/mine — see lib/dues-voting/http.ts (handleDuesReceiptsMine). */
import { handleDuesReceiptsMine } from "@/lib/dues-voting/http";

export async function GET(request: Request) {
  return handleDuesReceiptsMine(request);
}
