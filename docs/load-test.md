# Load test notes (Phase 10)

Goal from the build plan: timetable and notices pages stay usable on
throttled networks (the realistic student connection), not just fast
on office Wi-Fi.

## Script

`scripts/load-test.mjs` (no dependencies, Node ≥ 20):

```bash
bun run build && bun run start &          # or a staging URL
node scripts/load-test.mjs --base http://localhost:3000 --concurrency 10 --requests 200
```

It hits `/timetable`, `/announcements`, `/` round-robin and reports
errors, rps and p50/p95/p99 latency. It refuses non-localhost
targets unless `--allow-remote` is passed — only ever point it at
staging you own, never production, and keep concurrency ≤ 50.

## Throttled-network method

Server latency is only half the story. For the network profile:

1. Chrome DevTools → Network → throttling preset "Slow 4G"
   (and a custom ~400 kbps / 400 ms RTT profile for worst-case).
2. Cold-load `/timetable` and `/announcements` at 390px width;
   record LCP, total transferred KB, and time to readable timetable.
3. Repeat warm (cache) — static assets should be near-instant;
   HTML is the long pole.
4. Targets to judge against: readable content < 3s on Slow 4G,
   page weight (HTML+CSS+JS, gzipped) kept as low as possible —
   record the actual numbers here after the first staging run.

## Results log

| Date | Target | Profile | p95 | Errors | Notes |
| --- | --- | --- | --- | --- | --- |
| 2027-01-01 | local prod build (`bun run start`) | localhost, c=10, n=200, paths /timetable /announcements / | 570 ms (p50 211, p99 599) | 0 | 40.1 rps on Amethyst; server-only baseline, NOT a throttled-network result — staging + Slow 4G still required before pilot |

## What to fix first if it is slow

- Pagination already caps list pages; check image sizes next
  (next.config caps device widths; no full-bleed photography yet).
- Prefer server components / less client JS on public pages over
  caching heroics; the Worker + CDN cache static assets already.
- Database-backed pages: check the portal/public queries use the
  Phase 3/4 indexes before adding cache layers.
