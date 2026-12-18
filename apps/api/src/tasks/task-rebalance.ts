import { assignBlocks } from './housekeeping-planner';
import { assignWithCapacity } from './capacity';

export const MANUAL_ASSIGN_NOTE = 'Assigned manually';
const MOVABLE = ['PENDING', 'ASSIGNED'];

export interface RebalanceTask {
  id: string;
  roomNumber: string;
  status: string;
  assignedEmployeeId: string | null;
  estimatedMinutes: number | null;
  isLocked: boolean;
  // a supervisor picked this housekeeper by hand, so it is never moved automatically
  pinned: boolean;
  floor?: number | null;
  liveMinutes?: number;
}

export interface CapacityLimit { limit: number; floorPenalty: number }

export interface RebalanceMove { taskId: string; employeeId: string }

export function planRebalance(tasks: RebalanceTask[], housekeeperIds: string[], fallbackMinutes = 25, capacity?: CapacityLimit): { moves: RebalanceMove[]; movable: number; overLimit: string[] } {
  if (housekeeperIds.length === 0) return { moves: [], movable: 0, overLimit: [] };
  const loads = housekeeperIds.map(() => 0);
  const floors: (number | null)[][] = housekeeperIds.map(() => []);
  const movable: RebalanceTask[] = [];
  for (const t of tasks) {
    if (MOVABLE.includes(t.status) && !t.isLocked && !t.pinned) { movable.push(t); continue; }
    const idx = t.assignedEmployeeId ? housekeeperIds.indexOf(t.assignedEmployeeId) : -1;
    if (idx >= 0) { loads[idx] += t.liveMinutes ?? t.estimatedMinutes ?? fallbackMinutes; floors[idx].push(t.floor ?? null); }
  }
  const items = movable.map(t => ({ id: t.id, number: t.roomNumber, minutes: t.estimatedMinutes ?? fallbackMinutes, floor: t.floor ?? null }));
  let owner: Map<string, number>;
  let overLimit: string[] = [];
  if (capacity) {
    const result = assignWithCapacity(items, loads.map((minutes, k) => ({ minutes, floors: floors[k] })), capacity.limit, capacity.floorPenalty);
    owner = result.owner;
    overLimit = result.over.map(k => housekeeperIds[k]);
  } else {
    owner = assignBlocks(items, loads);
  }
  const moves: RebalanceMove[] = [];
  for (const t of movable) {
    const idx = owner.get(t.id);
    if (idx === undefined) continue;
    const employeeId = housekeeperIds[idx];
    if (t.assignedEmployeeId !== employeeId || t.status !== 'ASSIGNED') moves.push({ taskId: t.id, employeeId });
  }
  return { moves, movable: movable.length, overLimit };
}
