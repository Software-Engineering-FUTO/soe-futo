/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** POST /api/auth/verify — see lib/auth/http.ts (handleVerify). */
import { handleVerify } from "@/lib/auth/http";

export async function POST(request: Request) {
  return handleVerify(request);
}
