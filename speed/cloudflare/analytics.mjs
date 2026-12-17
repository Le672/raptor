export async function readSpeedAnalytics(db, days, now = Date.now()) {
  const dayMs = 86_400_000;
  const bj = 8 * 3_600_000;
  const start = Math.floor((now + bj) / dayMs) * dayMs - bj - ((days === 30 ? 30 : 7) - 1) * dayMs;
  const [byDay, distribution] = await Promise.all([
    db.prepare(`SELECT date(created_at/1000,'unixepoch','+8 hours') AS label,
      SUM(bytes) AS bytes, count(*) AS sessions, SUM(finished) AS finished
      FROM speed_runs WHERE created_at>=? AND bytes>0 GROUP BY label ORDER BY label`).bind(start).all(),
    db.prepare(`SELECT CASE WHEN bytes < 100000000 THEN '<100 MB'
        WHEN bytes < 1000000000 THEN '100 MB–1 GB'
        WHEN bytes < 10000000000 THEN '1–10 GB'
        ELSE '≥10 GB' END AS label,
      count(*) AS sessions, SUM(bytes) AS bytes
      FROM speed_runs WHERE created_at>=? AND bytes>0 GROUP BY label ORDER BY MIN(bytes)`).bind(start).all(),
  ]);
  return {days:byDay.results || [],distribution:distribution.results || [],start:new Date(start + bj).toISOString().slice(0,10)};
}
