// Minutes actually spent working when jobs can run side by side: overlapping start-to-finish periods are counted once,
// so three rooms worked together over 60 minutes are 60 minutes, not 180.
export function busyMinutes(jobs: { startedAt: Date | null; completedAt: Date | null }[]): number {
  const periods = jobs
    .filter((j): j is { startedAt: Date; completedAt: Date } => !!j.startedAt && !!j.completedAt && j.completedAt > j.startedAt)
    .map(j => [j.startedAt.getTime(), j.completedAt.getTime()])
    .sort((a, b) => a[0] - b[0]);
  let total = 0, end = 0;
  for (const [from, to] of periods) {
    if (to <= end) continue;
    total += to - Math.max(from, end);
    end = to;
  }
  return Math.round(total / 60_000);
}

export function stoppedSessions(history: { event: string; createdAt: Date }[]): { startedAt: Date; completedAt: Date }[] {
  const out: { startedAt: Date; completedAt: Date }[] = [];
  let open: Date | null = null;
  for (const h of history) {
    if (h.event === 'TASK_STARTED') open = h.createdAt;
    else {
      if (open && h.event === 'TASK_STOPPED') out.push({ startedAt: open, completedAt: h.createdAt });
      open = null;
    }
  }
  return out;
}
