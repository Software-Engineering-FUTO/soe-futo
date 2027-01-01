/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** Portal nav / SIWES level-gate tests. Run with `bun run test`. */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canAccessSiwes,
  isPortalNavActive,
  portalNavForViewer,
  PORTAL_NAV,
} from "../lib/portal-nav.ts";

test("every sidebar item is a distinct route, search is not one", () => {
  const hrefs = PORTAL_NAV.map((item) => item.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.ok(hrefs.every((href) => href.startsWith("/portal")));
  assert.ok(!hrefs.some((href) => href.includes("#")));
  assert.ok(!PORTAL_NAV.some((item) => item.label === "Search"));
  for (const expected of [
    "/portal",
    "/portal/notices",
    "/portal/timetable",
    "/portal/materials",
    "/portal/past-questions",
    "/portal/events",
    "/portal/dues",
    "/portal/voting",
    "/portal/siwes",
    "/portal/profile",
    "/portal/settings",
  ]) {
    assert.ok(hrefs.includes(expected), `missing ${expected}`);
  }
});

test("100L students do not see SIWES & projects", () => {
  assert.equal(canAccessSiwes({ role: "student", level: "100L" }), false);
  const labels = portalNavForViewer({ role: "student", level: "100L" }).map(
    (item) => item.label,
  );
  assert.ok(!labels.includes("SIWES & projects"));
});

test("200L and above see SIWES & projects", () => {
  for (const level of ["200L", "300L", "400L", "500L"]) {
    assert.equal(canAccessSiwes({ role: "student", level }), true, level);
    assert.ok(
      portalNavForViewer({ role: "student", level }).some(
        (item) => item.href === "/portal/siwes",
      ),
      level,
    );
  }
});

test("SIWES gate fails closed without a known level; staff keep access", () => {
  assert.equal(canAccessSiwes({ role: "student" }), false);
  assert.equal(canAccessSiwes({ role: "student", level: "600L" }), false);
  assert.equal(canAccessSiwes({ role: "class_rep", level: "100L" }), false);
  assert.equal(canAccessSiwes({ role: "admin" }), true);
  assert.equal(canAccessSiwes({ role: "lecturer" }), true);
});

test("active state: Today only on /portal, sections match sub-routes", () => {
  assert.equal(isPortalNavActive("/portal", "/portal"), true);
  assert.equal(isPortalNavActive("/portal/notices", "/portal"), false);
  assert.equal(isPortalNavActive("/portal/notices", "/portal/notices"), true);
  assert.equal(isPortalNavActive("/portal/dues", "/portal/voting"), false);
});
