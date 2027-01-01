/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/dues/payments/reject — see lib/dues-voting/http.ts (handleDuesPaymentReject). */
import { handleDuesPaymentReject } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleDuesPaymentReject(request);
}
