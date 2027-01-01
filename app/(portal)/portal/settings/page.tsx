/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * /portal/settings — notification preferences + delete account
 * (Phases 9/10). The portal layout already gated the session
 * server-side; the APIs re-check and fail closed until wired.
 */
import type { Metadata } from "next";
import { PortalSettings } from "@/components/portal-settings";
import { NOINDEX_METADATA } from "@/lib/site-metadata";

export const metadata: Metadata = {
  title: "Settings — MyASES portal",
  ...NOINDEX_METADATA,
};

export default function PortalSettingsPage() {
  return <PortalSettings />;
}
