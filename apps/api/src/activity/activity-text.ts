// Plain-language labels for the activity log, so nobody has to read raw codes.

const LABELS: Record<string, string> = {
  TASK_STOPPED: 'Cleaning stopped',
  TASK_MERGED: 'Duplicate tasks combined', TASKS_MERGED: 'Duplicate tasks combined',
  LEAVE_REQUESTED: 'Time off requested', LEAVE_APPROVED: 'Time off approved', LEAVE_DENIED: 'Time off denied', LEAVE_REVOKED: 'Approved time off cancelled', LEAVE_CANCELLED: 'Time off request withdrawn',
  SCHEDULE_ADDED: 'Shift added', SCHEDULE_CHANGED: 'Shift changed', SCHEDULE_REMOVED: 'Shift removed', SCHEDULE_COPIED: 'Schedule copied forward',
  EMPLOYEE_ADDED: 'Employee added', EMPLOYEE_CHANGED: 'Employee details changed', EMPLOYEE_REMOVED: 'Employee removed',
  STAFF_LOGIN_CREATED: 'Staff login created', STAFF_PASSWORD_RESET: 'Staff password reset', STAFF_LOGIN_DISABLED: 'Staff login disabled', STAFF_LOGIN_ENABLED: 'Staff login enabled',
  PLANNER_SETTINGS_CHANGED: 'Planner settings changed',
  MAINTENANCE_APPROVED: 'Maintenance work approved', MAINTENANCE_SENT_BACK: 'Maintenance work sent back', MAINTENANCE_PHOTOS_ADDED: 'Maintenance photos added',
  RESERVATION_IMPORT: 'Guest list uploaded', RESERVATION_ROOM_CHANGED: 'Reservation moved to another room',
  PASSWORD_CHANGED: 'Password changed', RECORDS_EXPORTED: 'Records downloaded',
};

export const actionLabel = (action: string) => LABELS[action] ?? action.toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

const SECRET_KEY = /pass(word)?|token|secret|hash/i;
// Never let a secret reach the screen or a download, even if something put one in the details by mistake.
export function safeDetails(details: unknown): unknown {
  if (Array.isArray(details)) return details.map(safeDetails);
  if (details && typeof details === 'object') return Object.fromEntries(Object.entries(details as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[hidden]' : safeDetails(v)]));
  return details;
}

export function summarize(action: string, details: any): string {
  const d = details ?? {};
  const range = d.startDate ? (d.endDate && d.endDate !== d.startDate ? `${d.startDate} to ${d.endDate}` : d.startDate) : '';
  switch (action) {
    case 'LEAVE_REQUESTED': return `${d.employee ?? 'Employee'}: ${range}${d.allDay === false ? ` ${d.startTime}-${d.endTime}` : ''}. ${d.reason ?? ''}`.trim();
    case 'LEAVE_APPROVED': return `${d.employee}: ${range}. ${d.shiftsTakenOff ? `${d.shiftsTakenOff} shift(s) taken off the schedule. ` : ''}${d.roomsFreed ? `${d.roomsFreed} room(s) freed for reassignment. ` : ''}${d.note ?? ''}`.trim();
    case 'LEAVE_DENIED': return `${d.employee}: ${range}. Reason: ${d.note ?? ''}`.trim();
    case 'LEAVE_REVOKED': return `${d.employee}: ${range}. ${d.shiftsRestored ?? 0} shift(s) restored. ${d.note ?? ''}`.trim();
    case 'LEAVE_CANCELLED': return 'Withdrawn by the employee';
    case 'SCHEDULE_ADDED': case 'SCHEDULE_CHANGED': case 'SCHEDULE_REMOVED': return `${d.employee} on ${d.date}`;
    case 'SCHEDULE_COPIED': return `${d.shiftsToAdd ?? 0} shifts added for ${d.from} to ${d.to}${d.shiftsToReplace ? `, ${d.shiftsToReplace} replaced` : ''}${d.skippedBecauseOfLeave ? `, ${d.skippedBecauseOfLeave} skipped for time off` : ''}${d.skippedBecauseAlreadyScheduled ? `, ${d.skippedBecauseAlreadyScheduled} already scheduled` : ''}`;
    case 'TASKS_MERGED': return `${d.tasksCombined ?? 0} duplicate task(s) combined into ${d.groups ?? 0}`;
    case 'TASK_STOPPED': return `${d.employee}, ${d.job}. ${d.note}`;
    case 'TASK_MERGED': return `Same job requested again${d.addedNote ? `. Note added: ${d.addedNote}` : ''}`;
    case 'EMPLOYEE_ADDED': case 'EMPLOYEE_REMOVED': return `${d.name}`;
    case 'EMPLOYEE_CHANGED': return `${d.name}: ${Object.keys(d.changed ?? {}).join(', ')}`;
    case 'RECORDS_EXPORTED': return `${d.kind ?? 'Records'} ${d.from ?? ''} to ${d.to ?? ''}`;
    case 'PLANNER_SETTINGS_CHANGED': return 'Cleaning times or shift length changed';
    default: return '';
  }
}
