/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import type { Metadata } from "next";
import { pageMetadata } from "@/lib/site-metadata";

/**
 * Metadata lives in this server layout because the page itself is a
 * client component (level filter + search) and cannot export metadata.
 * Detail routes under this segment override it with generateMetadata.
 */
export const metadata: Metadata = pageMetadata({
  title: "Timetable — MyASES (demo)",
  description: "Sample weekly lecture timetable by level on the MyASES demo site. Confirm real times with your class rep.",
  path: "/timetable",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
