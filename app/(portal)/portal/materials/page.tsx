"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/materials — course materials on their own page.
import { PortalMaterials } from "@/components/portal-materials";
import { usePortal } from "@/components/portal-shell";
import { materials } from "@/lib/demo-portal-data";
import { courses } from "@/lib/sample-data";

export default function PortalMaterialsPage() {
  const { level } = usePortal();
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Materials</h1>
      <PortalMaterials
        level={level}
        courses={courses.filter((c) => c.level === level)}
        materials={materials.filter((m) => m.level === level)}
      />
    </div>
  );
}
