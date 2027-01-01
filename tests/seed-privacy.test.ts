/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Seed privacy (Phase 4): validation errors and reports carry counts /
 * row positions only, never a student's name or reg number. Synthetic
 * rows only — no real class-list data in tests.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { validateStudents, type FlexibleStudentRow } from "../lib/seed.ts";

const SYNTHETIC: FlexibleStudentRow[] = [
  { sn: 1, level: "200L", fullName: "SYNTHETIC ONE", regNumber: "20990000001" },
  { sn: 1, level: "400L", fullName: "SYNTHETIC TWO", regNumber: null },
];

test("validateStudents reports counts only for valid synthetic rows", () => {
  assert.deepEqual(validateStudents(SYNTHETIC), {
    levels: { "200L": 1, "400L": 1 },
    total: 2,
  });
});

test("validateStudents errors never echo name or reg number", () => {
  const badRows: FlexibleStudentRow[][] = [
    [{ sn: 0, level: "200L", fullName: "SYNTHETIC ONE", regNumber: "20990000001" }],
    [{ sn: 1, level: "900L", fullName: "SYNTHETIC ONE", regNumber: "20990000001" }],
    [{ sn: 1, level: "200L", fullName: "  ", regNumber: "20990000001" }],
    [{ sn: 1, level: "200L", fullName: "SYNTHETIC ONE", regNumber: "not-a-reg" }],
    [...SYNTHETIC, { ...SYNTHETIC[0] }],
  ];
  for (const rows of badRows) {
    assert.throws(
      () => validateStudents(rows),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.ok(!message.includes("SYNTHETIC"), message);
        assert.ok(!message.includes("20990000001"), message);
        assert.match(message, /seed row \d+/);
        return true;
      },
    );
  }
});
