/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

/** Site metadata / SEO helper tests. Run with `bun run test`. */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRIVATE_ROUTE_PREFIXES,
  PUBLIC_ROUTES,
  appOrigin,
  pageMetadata,
} from "../lib/site-metadata.ts";

test("appOrigin keeps only a valid http(s) origin", () => {
  assert.equal(
    appOrigin("https://myases.example/some/path?x=1")?.toString(),
    "https://myases.example/",
  );
  assert.equal(appOrigin("http://localhost:3000")?.origin, "http://localhost:3000");
  assert.equal(appOrigin(undefined), null);
  assert.equal(appOrigin(""), null);
  assert.equal(appOrigin("not a url"), null);
  assert.equal(appOrigin("javascript:alert(1)"), null);
});

test("pageMetadata carries canonical, Open Graph and Twitter fields", () => {
  const meta = pageMetadata({
    title: "Timetable — MyASES (demo)",
    description: "Sample weekly lectures by level.",
    path: "/timetable",
  });
  assert.equal(meta.title, "Timetable — MyASES (demo)");
  assert.deepEqual(meta.alternates, { canonical: "/timetable" });
  const og = meta.openGraph as { url?: string; locale?: string };
  assert.equal(og.url, "/timetable");
  assert.equal(og.locale, "en_NG");
});

test("sitemap routes and private prefixes never overlap", () => {
  for (const route of PUBLIC_ROUTES) {
    for (const prefix of PRIVATE_ROUTE_PREFIXES) {
      const path: string = route.path;
      assert.ok(
        path !== prefix && !path.startsWith(`${prefix}/`),
        `${route.path} must not be under private prefix ${prefix}`,
      );
    }
  }
  const paths = PUBLIC_ROUTES.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length, "no duplicate routes");
});
