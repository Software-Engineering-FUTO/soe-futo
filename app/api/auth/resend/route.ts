/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/resend — see lib/auth/http.ts (handleResend). */
import { handleResend } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleResend(request);
}
