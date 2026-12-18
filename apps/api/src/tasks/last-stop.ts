// The latest reason a job was stopped, sent along with task lists so it can be shown on the card.
export const LAST_STOP = {
  where: { event: 'TASK_STOPPED' }, orderBy: { createdAt: 'desc' as const }, take: 1, select: { notes: true, createdAt: true },
};
