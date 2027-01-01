/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Load test for the public timetable + notices pages (Phase 10).
 * No dependencies: Node >= 20 fetch. See docs/load-test.md for the
 * throttled-network method and how to read the numbers.
 *
 * Safety: refuses non-localhost targets unless --allow-remote is
 * passed explicitly, and caps concurrency/requests, so it can never
 * be pointed at production by accident.
 *
 * Usage:
 *   node scripts/load-test.mjs [--base http://localhost:3000]
 *     [--concurrency 10] [--requests 200] [--allow-remote]
 */

const args = process.argv.slice(2);
function flag(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const base = flag("base", "http://localhost:3000").replace(/\/$/, "");
const concurrency = Math.min(50, Math.max(1, Number(flag("concurrency", "10"))));
const total = Math.min(2000, Math.max(1, Number(flag("requests", "200"))));
const allowRemote = args.includes("--allow-remote");

const host = new URL(base).hostname;
const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
if (!isLocal && !allowRemote) {
  console.error(
    `Refusing non-local target ${base}. Pass --allow-remote only for a staging URL you own.`,
  );
  process.exit(2);
}

const PATHS = ["/timetable", "/announcements", "/"];
const latencies = [];
let errors = 0;
let done = 0;

async function worker(id) {
  while (done < total) {
    const n = done++;
    if (n >= total) break;
    const path = PATHS[(n + id) % PATHS.length];
    const started = performance.now();
    try {
      const res = await fetch(`${base}${path}`, {
        headers: { "user-agent": "myases-load-test" },
      });
      await res.arrayBuffer();
      if (!res.ok) errors += 1;
      latencies.push(performance.now() - started);
    } catch {
      errors += 1;
    }
  }
}

const startedAll = performance.now();
await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)));
const wallMs = performance.now() - startedAll;

latencies.sort((a, b) => a - b);
const pct = (p) =>
  latencies.length
    ? latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))]
    : NaN;

console.log(`base=${base} paths=${PATHS.join(",")}`);
console.log(
  `requests=${total} concurrency=${concurrency} errors=${errors} wall=${(wallMs / 1000).toFixed(2)}s rps=${(total / (wallMs / 1000)).toFixed(1)}`,
);
console.log(
  `latency ms p50=${pct(50).toFixed(0)} p95=${pct(95).toFixed(0)} p99=${pct(99).toFixed(0)} max=${(latencies.at(-1) ?? NaN).toFixed(0)}`,
);
process.exit(errors > 0 ? 1 : 0);
