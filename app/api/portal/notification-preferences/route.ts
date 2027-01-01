/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** GET+POST /api/portal/notification-preferences — see lib/notifications/http.ts. Fail-closed 503 until DB + email are wired. */
import {
  handlePreferencesGet,
  handlePreferencesUpdate,
} from "@/lib/notifications/http";

export async function GET(request: Request) {
  return handlePreferencesGet(request);
}

export async function POST(request: Request) {
  return handlePreferencesUpdate(request);
}
