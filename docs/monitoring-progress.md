# Live Monitoring - progress log

Demo/simulated monitoring layer on branch `feature/live-monitoring`.

## Stage 1 - Reference data and read API: done
- Files: `server/sql/monitoring.sql`, `server/src/monitoring/config.js`, `server/src/monitoring/reference-data.js`, `server/src/monitoring/seed-reference.js`, `server/src/monitoring/router.js`, `server/src/db.js`, `server/src/seed.js`, `server/src/routes.js`, `server/package.json`, `package.json`.
- Verified: `node --check` on new files; `npm run migrate`; `seed:reference` run twice -> 23 sites, 125 facilities, 13 rigs, 8 SCADA groups, 64 parameter defs, no duplicates; parameter counts GGS 20, GCS 9, GCP 4, ETP 4, WIP 4, CTF 4, CPP 3, WHI 7, WHI-SRP 4, WHI-CBM 5; smoke test login + `/api/monitoring/{sites,rigs,parameters}`, `/api/analytics/production`, `/api/timeline` all 200.
- Open issues: none.

## Stage 2 - Simulator: done
- Files: `server/src/monitoring/bus.js`, `server/src/monitoring/simulator.js`, `server/src/monitoring/router.js`, `server/src/index.js`.
- Verified: 1341 tags (1095 live) generated; 2s tick random-walk; `/latest` values change; pause freezes values; resume works; readings persisted downsampled (one batch per tag per 30s) with 3-day prune timer.
- Open issues: none.

## Stage 3 - Anomaly engine and alarms: done
- Files: `server/src/monitoring/rules.js`, `server/src/monitoring/alarms.js`, `server/test/rules.test.js`, `server/src/monitoring/router.js`, `server/src/monitoring/simulator.js`, `server/src/index.js`, `server/package.json`.
- Verified: `npm test` 10/10 pass (high/low warn+critical, rate-of-change, flatline, stale, out-of-range, status mismatch compressor/pump, NOT_INSTALLED/NOT_INTEGRATED, status tags). Integration: inject spike/stuck/dropout/trip each raised expected alarms; SUPERVISOR ack with note produced ACKNOWLEDGED event; auto-clear produced CLEARED events; EMPLOYEE ack 403; SUPERVISOR inject 403. `alarm_events` append-only trigger in `monitoring.sql`.
- Open issues: none.

## Stage 4 - Live stream: done
- Files: `server/src/monitoring/router.js`, `client/src/useLiveStream.jsx`.
- Verified: authenticated SSE returns `text/event-stream`, `no-cache, no-transform`, `X-Accel-Buffering: no`; 2 s batched `tags` frames (1095 live tags) received; unauthenticated request 401. Client hook uses EventSource with 2.5 s auto-reconnect and exports `ConnectionBadge`.
- Open issues: none (connection badge mounted in Stage 5 UI).

## Stage 5 - Live Monitor UI: done
- Files: `client/src/monitoring.jsx`, `client/src/App.jsx`, `client/src/styles.css`, `server/src/monitoring/simulator.js` (recent history + trend), `server/src/monitoring/router.js` (`GET /tags/:id/history`).
- Verified: client production build passes; `/latest` returns tags with trend; `/tags/:id/history` returns merged persisted + in-memory samples and recent alarms; S11 all NOT_INTEGRATED; WHI shows normal + NOT_INSTALLED cards. UI: one data-driven component, facility tabs + site selector, SVG gauge / level bar / LED / flow sparkline, quality + age, alarm pulse classes, drawer with Recharts history + alarms, DEMO DATA badge, connection badge.
- Open issues: none.

## Stage 6 - Overview, Alarms, Data Availability, Demo controls: done
- Files: `server/src/monitoring/router.js` (`GET /overview`), `client/src/monitoring.jsx` (Overview, Alarms, DataAvailability, DemoControls), `client/src/App.jsx` (nav/routes/role guards), `client/src/styles.css`.
- Verified: `/overview` returns KPIs, 23-site health grid, recent events; rigs 13 / SCADA groups 8; EMPLOYEE gets 403 on pause/speed/inject; ack button and demo nav hidden for non-SUPERVISOR/ADMIN and non-ADMIN respectively; client build passes.
- Open issues: none.

## Stage 7 - Commands ("to and fro") for control tags: done
- Files: `server/src/monitoring/commands.js` (append-only lifecycle rows SENT/ACKED/FAILED/TIMEOUT, simulator ack 1-3 s, ~10% failure, ~5% timeout, status tag flip, `command_failed` alarm), `server/src/monitoring/router.js` (`GET/POST /commands`, SUPERVISOR/ADMIN via `supervisorOrAdmin`), `client/src/monitoring.jsx` (drawer Start/Stop button + confirm modal + lifecycle + history for SUPERVISOR/ADMIN), `client/src/App.jsx` (passes `user` to LiveMonitor).
- Verified: EMPLOYEE POST /commands -> 403; supervisor command returns SENT then ACKED/FAILED/TIMEOUT; successful ACK flips control tag and matching STATUS tag; failure raises `command_failed` alarm and opens an alarm event; SSE emits `{type:'command'}` frames for each transition; `GET /commands?tagId=` returns grouped lifecycle events; client build passes.
- Open issues: none.

## Stage 8 - Documentation, tests and soak check: done
- Files: `README.md` (Live monitoring (DEMO) section), `docs/monitoring-progress.md`.
- Checks: `npm test` -> 10/10 rule tests pass; `npm --prefix client run build` passes; all monitoring endpoints smoke-tested (sites, rigs, scada-groups, parameters, latest, overview, history, alarms, ack, sim controls/inject, commands, SSE); role enforcement verified (EMPLOYEE 403 on inject/pause/speed/commands; SUPERVISOR 403 on inject/pause/speed).
- Soak: 3-minute run (~2190 readings rows/min = 1095 live tags x 2/min; server RSS 87.7 MB). Persisted readings stayed far under the 3-day prune window; pruner runs every 5 min.
- Open issues / notes: monitoring is DEMO data only; simulator lives in the API process (single instance); full 10-minute soak was shortened to 3 minutes.
