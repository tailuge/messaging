# Live traffic sample — 2026-12-03

Raw record of the counters served by `https://billiards-network.onrender.com` at capture time,
covering the current process uptime only. Everything below is copied from the API responses as
returned: no aggregation, conversion, rounding or unit changes. Historical series were left out
(see *Not included* at the end).

## Capture

| item | value |
| --- | --- |
| server | `https://billiards-network.onrender.com` |
| captured at | `2026-12-03T06:41:08.009Z` (`/api/net/history` `.ts` = 1796280068009) |
| `/api/stats` `.ts` | `2026-12-03T06:41:08.716Z` |
| fetch method | `curl --compressed` (gzip) |
| `/api/net/history` window | 634 minutes, resolution 60 min |

### Endpoint payload sizes at capture

| endpoint | HTTP | decompressed bytes | gzip bytes on the wire |
| --- | --- | --- | --- |
| `/api/usage` | 200 | 94479 | 11583 |
| `/api/net/history` | 200 | 72086 | 23713 |
| `/api/summary` | 200 | 6243 | 1494 |
| `/api/online/presence` | 200 | 3449 | 1002 |
| `/api/presence/history` | 200 | 10140 | 1815 |
| `/api/stats` | 200 | 42572 | 8128 |
| `/nchan_stats` | 200 | 444 | 444 |

## Outbound bandwidth by hour (Render's own metering, `renderstat.png`)

These are Render.com's measured outbound-bandwidth numbers, not our process counters. **This
is the number that counts against the 5 GB/month egress target** — the `net_history`/`api` byte
totals above are internal instrumentation and will not match it.

Values in MB, read off the chart image (the chart notes "This graph's resolution is fixed at one
data point per hour"). Lines are named by colour because the screenshot's legend is not legible;
times are the chart's x-axis labels, not converted to UTC.

| time | green | yellow | purple |
| --- | ---: | ---: | ---: |
| 7pm | 0.4 | 0.9 | 0.3 |
| 8pm | 0.1 | 0.4 | 0.1 |
| 9pm | 0.1 | 0.1 | 0.1 |
| 10pm | 0.4 | 0.1 | 0.1 |
| 11pm | 1.2 | 0.9 | 0.4 |
| 12am | 1.8 | 1.5 | 0.5 |
| 1am | 2.7 | 2.6 | 0.7 |
| 2am | 3.6 | 3.0 | 1.0 |
| 3am | 3.9 | 2.8 | 0.7 |
| 4am | 3.4 | 2.0 | 0.5 |
| 5am | 3.2 | 2.2 | 0.7 |
| 6am | 3.2 | 2.2 | 0.8 |

Month to date in the same screenshot: **222 MB of the 5 GB/month allowance (a bit over 4%)**,
split as HTTP responses 83 MB, websocket responses 96 MB, service-initiated 41 MB,
service-initiated private link 0 MB.

## Uptime and counters

| item | value |
| --- | --- |
| `uptime.seconds` | 37950 |
| `uptime.days` / `hours` / `mins` | 0 / 10 / 32 |
| `net_history.uptime_start` | 1796242118467 (`2026-12-02T20:08:38.467Z`) |
| `net_history.start` | 1796242080000 (`2026-12-02T20:08:00.000Z`) |
| `net_history.minutes` | 634 |
| `net_history.tx_bytes` | 82130452 |
| `net_history.accounted_bytes` | 48967799 |
| `net_history.unaccounted_bytes` | 33162653 |
| `nginx.accepts` / `handled` / `requests` | 18440 / 18440 / 47886 |
| `nginx.active` / `reading` / `writing` / `waiting` | 34 / 0 / 33 / 1 |
| `system.network.rx_bytes` | 110441078 |
| `system.network.tx_bytes` | 82164529 |

## Network totals since process start (`/api/net/history` → `totals`)

| field | value |
| --- | --- |
| `geo.calls` | 257 |
| `geo.out` | 13903 |
| `up.calls` | 4590 |
| `up.in` | 563128 |
| `up.out` | 20607481 |
| `up.ms` | 200581 |
| `up.peak.calls` | 18 |
| `up.peak.in` | 1134 |
| `up.peak.out` | 222 |
| `up.peak.ms` | 554 |
| `presence.in` | 779450 |
| `presence.out` | 27403079 |
| `meta` | 313054 |
| `presence.out.change` | 2523464 |
| `presence.msg.change` | 816 |
| `api.hdr_out` | 3139604 |
| `api.in` | 650786 |
| `presence.out.leave` | 3368554 |
| `presence.msg.leave` | 1959 |
| `publish.hdr_out` | 3007888 |
| `up.usage.calls` | 3023 |
| `up.usage.in` | 173749 |
| `up.usage.out` | 546381 |
| `up.usage.ms` | 95845 |
| `presence.subs` | 3029 |
| `up.arena.calls` | 628 |
| `up.arena.in` | 54992 |
| `up.arena.out` | 471687 |
| `up.arena.ms` | 28255 |
| `api.out` | 13227850 |
| `presence.out.join` | 18941944 |
| `presence.msg.join` | 4737 |
| `up.summary.calls` | 715 |
| `up.summary.in` | 27129 |
| `up.summary.out` | 18596848 |
| `up.summary.ms` | 62471 |
| `up.match.calls` | 201 |
| `up.match.in` | 305863 |
| `up.match.out` | 939888 |
| `up.match.ms` | 11871 |
| `presence.msg.unchanged` | 4448 |
| `presence.msg.legacy_hb` | 746 |
| `presence.out.other` | 4480 |
| `presence.msg.other` | 4 |
| `presence.unsubs` | 2953 |
| `presence.out.auto_leave` | 2078379 |
| `presence.msg.auto_leave` | 1062 |
| `presence.out.challenge` | 486258 |
| `presence.msg.challenge` | 93 |
| `presence.msg.dup_leave` | 271 |
| `table.subs` | 39 |
| `table.in` | 745290 |
| `table.out` | 1626250 |
| `table.unsubs` | 39 |
| `table.out.auto_leave` | 6437 |
| `table.msg.auto_leave` | 39 |
| `table.spectator_subs` | 12 |

## Routes since process start (`/api/net/history` → `routes`)

| route | calls | bytes |
| --- | --- | --- |
| `presence` | 3811 | 9175011 |
| `summary` | 206 | 1242789 |
| `stats` | 25 | 603557 |
| `usage` | 3024 | 592497 |
| `net-history` | 16 | 566974 |
| `hiscores` | 205 | 531668 |
| `arena` | 529 | 415707 |
| `presence-history` | 13 | 45891 |
| `match-results` | 117 | 40633 |
| `referrers` | 326 | 12612 |
| `tables` | 1 | 481 |
| `presence-beat` | 4974 | 30 |

## Subscribers at capture (`/api/net/history` → `subscribers`)

| field | value |
| --- | --- |
| `presence` | 48 |
| `tables` | 0 |
| `table_channels` | 0 |

## Nginx / Nchan at capture (`/api/stats`)

| field | value |
| --- | --- |
| `nginx.active` | 34 |
| `nginx.accepts` | 18440 |
| `nginx.handled` | 18440 |
| `nginx.requests` | 47886 |
| `nginx.reading` | 0 |
| `nginx.writing` | 33 |
| `nginx.waiting` | 1 |
| `nchan.total_published_messages` | 13616 |
| `nchan.stored_messages` | 4940 |
| `nchan.shared_memory_used` | 2612 |
| `nchan.shared_memory_limit` | 32768 |
| `nchan.channels` | 14 |
| `nchan.subscribers` | 32 |
| `nchan.redis_pending_commands` | 0 |
| `nchan.redis_connected_servers` | 0 |
| `nchan.redis_unhealthy_upstreams` | 0 |
| `nchan.total_redis_commands_sent` | 0 |
| `nchan.total_interprocess_alerts_received` | 76605 |
| `nchan.interprocess_alerts_in_transit` | 0 |
| `nchan.interprocess_queued_alerts` | 0 |
| `nchan.total_interprocess_send_delay` | 0 |
| `nchan.total_interprocess_receive_delay` | 0 |
| `nchan.nchan_version` | 1 |

## System at capture (`/api/stats` → `system`)

| field | value |
| --- | --- |
| `system.memory.used_bytes` | 23261184 |
| `system.memory.limit_bytes` | 536870912 |
| `system.memory.peak_bytes` | 31580160 |
| `system.cpu.used_usec` | 59199801 |
| `system.cpu.avg_pct` | 0.2 |
| `system.cpu.limit_cores` | 0.15 |
| `system.cpu.quota_us` | 15000 |
| `system.cpu.period_us` | 100000 |
| `system.cpu.nr_periods` | 48019 |
| `system.cpu.nr_throttled` | 322 |
| `system.cpu.throttled_usec` | 20849392 |
| `system.cpu.throttled_pct` | 0.7 |
| `system.cpu.throttled_avg_ms` | 64.7 |
| `system.network.rx_bytes` | 110441078 |
| `system.network.tx_bytes` | 82164529 |

## Process counters at capture (`/api/stats` → `system_stats`)

| field | value |
| --- | --- |
| `publish_requests_total` | 13005 |
| `presence_publish_total` | 7266 |
| `presence_leave_total` | 2232 |
| `presence_unsubscribe_total` | 2993 |
| `presence_unsubscribe_websocket_total` | 2993 |

## Snapshot sizes at capture

| item | value |
| --- | --- |
| `stats.online_users` | 19 ids |
| `/api/online/presence` `.ttl` | 130000 |
| `/api/summary` `recentMatches` | 32 entries |
| `/api/net/history` `series` keys | 37 (arrays of 634) |
| `/api/usage` series keys | 19 date series |
| `/api/stats` `ip_cache` / `referrer_cache` | 255 / 191 entries |

## Not included

- `/api/net/history` → `series`: the 634-point per-minute series behind the totals.
- `/api/usage` → the per-date usage series (`lobbyUsage`, `gameUsage`, …).
- `/api/presence/history` → sampled presence series.
- `/api/online/presence` → the 19 per-user presence records.
- `/api/summary` → `hiscores`, `topPlayers`, `recentMatches`.
- `/api/stats` → `net`: rolling 60-minute window (`window_minutes` 60, its `totals`, `routes`, `subscribers`).
- `/api/stats` → `ip_cache` (255 entries), `referrer_cache` (191 entries), `njs_logs` (19 lines).
