/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/dues/payments/confirm — see lib/dues-voting/http.ts (handleDuesPaymentConfirm). */
import { handleDuesPaymentConfirm } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleDuesPaymentConfirm(request);
}
