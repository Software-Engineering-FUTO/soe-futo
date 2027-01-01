"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/profile — profile on its own page (was a scroll section).
import { PortalProfile } from "@/components/portal-profile";
import { usePortal } from "@/components/portal-shell";

export default function PortalProfilePage() {
  const { viewer, level } = usePortal();
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Profile</h1>
      <PortalProfile viewer={viewer} level={level} />
    </div>
  );
}
