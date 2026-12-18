import { assignBlocks, roomNumberValue } from './housekeeping-planner';

export interface CapacityItem {
  id: string;
  number: string;
  minutes: number;
  floor: number | null;
}

export interface Holder {
  minutes: number;
  floors: (number | null)[];
}

const floorCount = (floors: (number | null)[]) => new Set(floors.filter((f): f is number => f !== null)).size;

export function loadOf(minutes: number, floors: (number | null)[], floorPenalty: number): number {
  return minutes + Math.max(0, floorCount(floors) - 1) * floorPenalty;
}

export interface CapacityAssignment {
  owner: Map<string, number>;
  loads: number[];
  // housekeeper indexes still over the limit after balancing
  over: number[];
}

// Same contiguous, room-number-ordered runs as `assignBlocks`, then any housekeeper who ends up over the limit
// (counting the extra-floor penalty) hands their first or last room to the neighbouring run, as long as that
// leaves both runs lighter than the one they came from. Runs stay contiguous, so floor clustering is kept.
export function assignWithCapacity(items: CapacityItem[], holders: Holder[], limit: number, floorPenalty: number): CapacityAssignment {
  const n = holders.length;
  const owner = assignBlocks(items.map(i => ({ id: i.id, number: i.number, minutes: i.minutes })), holders.map(h => h.minutes));
  if (n === 0) return { owner, loads: [], over: [] };

  const order = [...items].sort((a, b) => roomNumberValue(a.number) - roomNumberValue(b.number) || a.number.localeCompare(b.number));
  const blocks: CapacityItem[][] = holders.map(() => []);
  for (const it of order) {
    const k = owner.get(it.id);
    if (k !== undefined) blocks[k].push(it);
  }
  const load = (k: number, list: CapacityItem[]) =>
    loadOf(holders[k].minutes + list.reduce((s, i) => s + i.minutes, 0), [...holders[k].floors, ...list.map(i => i.floor)], floorPenalty);
  const loads = blocks.map((b, k) => load(k, b));

  for (let guard = 0; guard < 1000; guard++) {
    let best: { from: number; to: number; first: boolean; fromLoad: number; toLoad: number } | null = null;
    for (let k = 0; k < n && !best; k++) {
      if (loads[k] <= limit || !blocks[k].length) continue;
      for (const to of [k - 1, k + 1]) {
        if (to < 0 || to >= n) continue;
        const first = to < k;
        const moved = first ? blocks[k][0] : blocks[k][blocks[k].length - 1];
        const fromList = first ? blocks[k].slice(1) : blocks[k].slice(0, -1);
        const toList = first ? [...blocks[to], moved] : [moved, ...blocks[to]];
        const fromLoad = load(k, fromList);
        const toLoad = load(to, toList);
        if (Math.max(fromLoad, toLoad) >= loads[k]) continue;
        if (!best || Math.max(fromLoad, toLoad) < Math.max(best.fromLoad, best.toLoad)) best = { from: k, to, first, fromLoad, toLoad };
      }
    }
    if (!best) break;
    const moved = best.first ? blocks[best.from].shift()! : blocks[best.from].pop()!;
    if (best.first) blocks[best.to].push(moved); else blocks[best.to].unshift(moved);
    owner.set(moved.id, best.to);
    loads[best.from] = best.fromLoad;
    loads[best.to] = best.toLoad;
  }
  // a run that cannot be lightened any further stays as it is; the caller flags it
  const over = loads.map((l, k) => (l > limit ? k : -1)).filter(k => k >= 0);
  return { owner, loads, over };
}

export interface DeferCandidate { id: string; minutes: number }

// When the day's rooms do not fit in everyone's shift, decide which stayovers wait until tomorrow.
// `deferrable` comes lowest priority LAST, and only stayovers that are not owed today by the minimum-service rules
// may be in it. Check-outs are never part of this list. Returns what to defer and the minutes still over afterwards
// (that is overtime, flagged, with every check-out still assigned).
export function chooseDeferrals(totalMinutes: number, capacity: number, deferrable: DeferCandidate[]): { deferredIds: string[]; overtimeMinutes: number } {
  let over = totalMinutes - capacity;
  const deferredIds: string[] = [];
  for (let i = deferrable.length - 1; i >= 0 && over > 0; i--) {
    deferredIds.push(deferrable[i].id);
    over -= deferrable[i].minutes;
  }
  return { deferredIds, overtimeMinutes: Math.max(0, over) };
}
