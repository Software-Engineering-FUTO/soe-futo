/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/portal/dues/payments/submit — see lib/dues-voting/http.ts (handleDuesPaymentSubmit). */
import { handleDuesPaymentSubmit } from "@/lib/dues-voting/http";

export async function POST(request: Request) {
  return handleDuesPaymentSubmit(request);
}
