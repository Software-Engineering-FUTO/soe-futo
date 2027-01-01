// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |
"use client";

// Demo-only session. This is NOT authentication: there is no server, no
// password check and nothing secret is stored. The profile below lives in
// this browser's localStorage so the portal demo can show a signed-in
// state. Real sessions (HTTP-only cookies, rotating refresh tokens) are
// specified in spec/auth.md and replace this file wholesale.

import type { Level } from "./sample-data";
import { LEVELS } from "./sample-data";

export interface DemoSession {
  name: string;
  email: string;
  phone: string;
  level: Level;
  /** Sample reg number from the demo class-list signup, when present. */
  regNumber?: string;
  /** Free-text skills shown on the demo profile. */
  skills?: string;
  /** Portfolio/GitHub link shown on the demo profile. */
  link?: string;
}

const KEY = "soe-demo-session";

export function getSession(): DemoSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSession;
    if (!parsed.email || !LEVELS.includes(parsed.level)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: DemoSession) {
  window.localStorage.setItem(KEY, JSON.stringify(session));
}

export function clearSession() {
  window.localStorage.removeItem(KEY);
}
