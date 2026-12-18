// Who can reach what. Every route the API has is tried as each kind of login, so a new route that forgets its
// role rule fails here. Uses a throwaway organization and deletes it afterwards.
// Run from apps/api:  npx jest --rootDir=. --roots='<rootDir>/test' --testRegex='e2e-spec\.ts$'
process.env.ALLOW_REGISTRATION = 'true';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { recordHistory } from '../src/reservations/guest-history.store';
import { ParsedSummary } from '../src/reservations/inhouse-summary-parser';

jest.setTimeout(180_000);

const RUN = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Sparkling-Rooms-2026';
const NEW_PASSWORD = 'Folded-Towels-2027';

let app: INestApplication;
let prisma: PrismaService;
let base: string;
let orgId: string, propId: string;
let manager: string, housekeeper: string, technician: string;
let routes: { method: string; path: string }[] = [];

async function call(method: string, path: string, token?: string, json?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
  const text = await res.text();
  return { status: res.status, body: (res.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text || 'null') : null };
}
const url = (path: string) => path.replace(':propertyId', propId).replace(/:\w+/g, 'x');

// The only things each staff login may reach. Anything not matched here must be refused.
const OWN = /^\/api\/auth\//;
const PHOTO = /^\/api\/properties\/:propertyId\/maintenance\/:id\/photos\/:photoId$/;
const LEAVE = /^\/api\/properties\/:propertyId\/my\/leave(\/|$)/;
const HOUSEKEEPING = /^\/api\/properties\/:propertyId\/my\/housekeeping(\/|$)/;
const MAINTENANCE = /^\/api\/properties\/:propertyId\/my\/maintenance(\/|$)/;
const MY_MESSAGES = /^\/api\/properties\/:propertyId\/my\/messages(\/|$)/;
const PUBLIC = ['GET /api/auth/registration', 'POST /api/auth/register', 'POST /api/auth/login', 'POST /api/auth/refresh', 'POST /api/auth/logout'];

async function refused(token: string, list: typeof routes) {
  const open: string[] = [];
  for (const r of list) {
    const { status } = await call(r.method, url(r.path), token);
    if (status !== 403) open.push(`${r.method} ${r.path} → ${status}`);
  }
  return open;
}

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ThrottlerStorage).useValue({ increment: async () => ({ totalHits: 1, timeToExpire: 60 }) })
    .compile();
  app = mod.createNestApplication();
  configureApp(app, app.get(ConfigService));
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as any).port}`;
  prisma = app.get(PrismaService);

  const router = (app.getHttpAdapter().getInstance() as any)._router;
  routes = router.stack.filter((l: any) => l.route).flatMap((l: any) =>
    Object.keys(l.route.methods).map(m => ({ method: m.toUpperCase(), path: l.route.path as string })));

  const owner = await call('POST', '/api/auth/register', undefined, { organizationName: `ZZ ACCESS ${RUN}`, firstName: 'Test', lastName: 'Owner', email: `access-${RUN}@example.test`, password: PASSWORD });
  manager = owner.body.accessToken;
  orgId = (await prisma.organization.findFirstOrThrow({ where: { name: `ZZ ACCESS ${RUN}` } })).id;
  propId = (await prisma.property.create({ data: { organizationId: orgId, name: 'ZZ Access', code: `ACC${RUN}`, timezone: 'America/Chicago' } as any })).id;

  const staffLogin = async (department: string) => {
    const emp = await prisma.employee.create({ data: { organizationId: orgId, propertyId: propId, firstName: 'Test', lastName: department, department, jobRole: department, status: 'ACTIVE' } as any });
    const email = `${department.toLowerCase()}-${RUN}@example.test`;
    const made = await call('POST', `/api/properties/${propId}/employees/${emp.id}/account`, manager, { email });
    const first = await call('POST', '/api/auth/login', undefined, { email, password: made.body.temporaryPassword });
    // Until a new password is chosen everything is refused, which would make these checks prove nothing
    const changed = await call('POST', '/api/auth/change-password', first.body.accessToken, { currentPassword: made.body.temporaryPassword, newPassword: NEW_PASSWORD });
    return changed.body.accessToken as string;
  };
  housekeeper = await staffLogin('HOUSEKEEPING');
  technician = await staffLogin('MAINTENANCE');
});

afterAll(async () => {
  try {
    if (orgId) {
      await prisma.session.deleteMany({ where: { user: { organizationId: orgId } } });
      await prisma.organization.delete({ where: { id: orgId } });
    }
  } finally {
    await app?.close();
  }
});

describe('every route, by login', () => {
  it('found the routes to check, and each staff login works on its own pages', async () => {
    expect(routes.length).toBeGreaterThan(80);
    expect((await call('GET', `/api/properties/${propId}/my/housekeeping/day`, housekeeper)).status).toBe(200);
    expect((await call('GET', `/api/properties/${propId}/my/maintenance/jobs`, technician)).status).toBe(200);
    expect((await call('GET', `/api/properties/${propId}/tasks`, manager)).status).toBe(200);
  });

  it('needs a sign-in everywhere except signing in', async () => {
    const open: string[] = [];
    for (const r of routes.filter(r => !PUBLIC.includes(`${r.method} ${r.path}`))) {
      const { status } = await call(r.method, url(r.path));
      if (status !== 401) open.push(`${r.method} ${r.path} → ${status}`);
    }
    expect(open).toEqual([]);
  });

  it('lets a housekeeper reach only housekeeping, their leave and their own photos', async () => {
    expect(await refused(housekeeper, routes.filter(r => ![OWN, PHOTO, LEAVE, HOUSEKEEPING, MY_MESSAGES].some(x => x.test(r.path))))).toEqual([]);
  });

  it('lets maintenance reach only maintenance work, their leave and their own photos', async () => {
    expect(await refused(technician, routes.filter(r => ![OWN, PHOTO, LEAVE, MAINTENANCE, MY_MESSAGES].some(x => x.test(r.path))))).toEqual([]);
  });

  it('keeps the manager out of the staff apps, which act as the person signed in', async () => {
    expect(await refused(manager, routes.filter(r => [HOUSEKEEPING, MAINTENANCE, LEAVE, MY_MESSAGES].some(x => x.test(r.path))))).toEqual([]);
  });
});

describe('messages', () => {
  const at = (path = '') => `/api/properties/${propId}${path}`;

  it('keeps each person to their own conversation', async () => {
    const people = (await call('GET', at('/messages'), manager)).body.people;
    expect(people).toHaveLength(2);
    const maid = people.find((p: any) => p.team === 'HOUSEKEEPING').employeeId;

    expect((await call('POST', at(`/messages/${maid}`), manager, { body: 'Room 204 is a rush', important: true })).status).toBe(201);
    const hers = (await call('GET', at('/my/messages'), housekeeper)).body;
    expect(hers.messages.map((m: any) => m.body)).toEqual(['Room 204 is a rush']);
    expect(hers.unread).toBe(1);
    const theirs = (await call('GET', at('/my/messages'), technician)).body;
    expect(theirs.messages).toEqual([]);

    expect((await call('POST', at('/my/messages/read'), technician, { ids: [hers.messages[0].id] })).body).toEqual({ read: 0 });
    expect((await call('POST', at('/my/messages/read'), housekeeper, { ids: [hers.messages[0].id] })).body).toEqual({ read: 1 });

    expect((await call('POST', at('/my/messages'), housekeeper, { body: '  On my way  ' })).status).toBe(201);
    const inbox = (await call('GET', at('/messages'), manager)).body;
    expect(inbox.unread).toBe(1);
    expect(inbox.people[0]).toMatchObject({ employeeId: maid, unread: 1, last: { body: 'On my way', fromStaff: true } });
  });

  it('sends a team message to that team only, and refuses empty or unlisted input', async () => {
    expect((await call('POST', at('/messages'), manager, { audience: 'MAINTENANCE', body: 'Boiler room at 2' })).body).toEqual({ sent: 1 });
    expect((await call('GET', at('/my/messages'), technician)).body.messages).toHaveLength(1);
    expect((await call('GET', at('/my/messages'), housekeeper)).body.messages).toHaveLength(2);
    expect((await call('POST', at('/my/messages'), housekeeper, { body: '   ' })).status).toBe(400);
    expect((await call('POST', at('/my/messages'), housekeeper, { body: 'x', employeeId: 'someone' })).status).toBe(400);
    expect((await call('GET', at('/messages/not-a-person'), manager)).status).toBe(404);
  });
});

describe('pictures in messages', () => {
  const at = (path = '') => `/api/properties/${propId}${path}`;
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  async function upload(path: string, token: string, fields: Record<string, string>, files: Buffer[]) {
    const form = new FormData();
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    files.forEach((f, i) => form.append('photos', new Blob([new Uint8Array(f)]), `p${i}.png`));
    const res = await fetch(base + path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  const raw = (path: string, token: string) => fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });

  it('sends a picture, with or without words, and shows it only inside that conversation', async () => {
    const people = (await call('GET', at('/messages'), manager)).body.people;
    const maid = people.find((p: any) => p.team === 'HOUSEKEEPING').employeeId;
    const tech = people.find((p: any) => p.team === 'MAINTENANCE').employeeId;

    const sent = await upload(at(`/messages/${maid}`), manager, { body: '', important: 'true' }, [PNG]);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ body: '', important: true });
    const imageId = sent.body.images[0].id;

    const hers = (await call('GET', at('/my/messages'), housekeeper)).body.messages.find((m: any) => m.id === sent.body.id);
    expect(hers.images).toHaveLength(1);
    expect(JSON.stringify(hers)).not.toContain('data');
    const file = await raw(at(`/my/messages/images/${imageId}`), housekeeper);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
    expect(file.headers.get('content-type')).toContain('image/png');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');

    expect((await raw(at(`/my/messages/images/${imageId}`), technician)).status).toBe(404);
    expect((await raw(at(`/messages/${tech}/images/${imageId}`), manager)).status).toBe(404);
    expect((await raw(at(`/messages/${maid}/images/${imageId}`), manager)).status).toBe(200);
  });

  it('accepts a picture from staff, and refuses empty messages and files that are not pictures', async () => {
    expect((await upload(at('/my/messages'), housekeeper, {}, [PNG])).status).toBe(201);
    expect((await upload(at('/my/messages'), housekeeper, {}, [])).status).toBe(400);
    // A form says "false" as text; it must not turn into true
    const plain = await upload(at(`/messages/${(await call('GET', at('/messages'), manager)).body.people[0].employeeId}`), manager, { body: 'hello', important: 'false' }, [PNG]);
    expect(plain.body.important).toBe(false);
    expect((await upload(at('/my/messages'), housekeeper, { body: 'look' }, [Buffer.from('<script>alert(1)</script>')])).status).toBe(400);
    expect((await upload(at('/my/messages'), housekeeper, { body: 'x' }, Array(6).fill(PNG))).status).toBe(400);
  });
});

describe('manager changes to rooms and jobs', () => {
  const at = (path = '') => `/api/properties/${propId}${path}`;
  const room = (number: string, status: string, extra: object = {}) => prisma.room.create({ data: { propertyId: propId, number, status, ...extra } as any });
  const job = (roomId: string, number: string, type = 'CLEANING_CHECKOUT', status = 'ASSIGNED') => prisma.task.create({ data: { propertyId: propId, roomId, type, status, title: `${type === 'CLEANING_CHECKOUT' ? 'Checkout Clean' : 'Stayover Service'} – Rm ${number}`, estimatedMinutes: type === 'CLEANING_CHECKOUT' ? 35 : 20, priority: 'HIGH', scheduledFor: new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z') } as any });

  it('sets a room clean, dirty or off sale, and cancels the jobs that no longer make sense', async () => {
    const r = await room('901', 'CHECKOUT_PENDING');
    const t = await job(r.id, '901');
    const clean = await call('POST', at(`/rooms/${r.id}/set-status`), manager, { to: 'CLEAN' });
    expect(clean.body).toMatchObject({ status: 'CLEAN_VACANT', cancelledJobs: 1 });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('CANCELLED');
    expect((await call('POST', at(`/rooms/${r.id}/set-status`), manager, { to: 'CLEAN' })).status).toBe(400);

    expect((await call('POST', at(`/rooms/${r.id}/set-status`), manager, { to: 'OFF_SALE' })).body.status).toBe('OUT_OF_SERVICE');
    expect(await prisma.room.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: 'OUT_OF_SERVICE', isOutOfService: true });
    expect((await call('POST', at(`/rooms/${r.id}/set-status`), manager, { to: 'DIRTY' })).body.status).toBe('DIRTY_VACANT');
    expect(await prisma.room.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ isOutOfService: false, housekeepingStatus: 'DIRTY' });
    expect((await call('POST', at(`/rooms/${r.id}/set-status`), manager, { to: 'SOMETHING' })).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { propertyId: propId, action: 'ROOM_STATUS_SET', resourceId: r.id } })).toBe(3);
  });

  it('keeps guests in their rooms and out-of-order rooms on their own return flow', async () => {
    const occupied = await room('902', 'OCCUPIED_SERVICE_REQUIRED');
    expect((await call('POST', at(`/rooms/${occupied.id}/set-status`), manager, { to: 'OFF_SALE' })).status).toBe(409);
    expect((await call('POST', at(`/rooms/${occupied.id}/set-status`), manager, { to: 'CLEAN' })).body.status).toBe('OCCUPIED_CLEAN');
    const broken = await room('903', 'OUT_OF_ORDER', { isOutOfOrder: true });
    expect((await call('POST', at(`/rooms/${broken.id}/set-status`), manager, { to: 'CLEAN' })).status).toBe(409);
    const busy = await room('904', 'CLEANING_IN_PROGRESS');
    await job(busy.id, '904', 'CLEANING_CHECKOUT', 'IN_PROGRESS');
    expect((await call('POST', at(`/rooms/${busy.id}/set-status`), manager, { to: 'DIRTY' })).status).toBe(409);
  });

  it('switches a job from check-out to stayover and back, and records it', async () => {
    const r = await room('905', 'CHECKOUT_PENDING');
    const t = await job(r.id, '905');
    const toStay = await call('PATCH', at(`/tasks/${t.id}/type`), manager, { type: 'CLEANING_STAYOVER', note: 'Guest extended two nights' });
    expect(toStay.body).toMatchObject({ type: 'CLEANING_STAYOVER', title: 'Stayover Service – Rm 905', priority: 'NORMAL', room: { status: 'OCCUPIED_SERVICE_REQUIRED' } });
    expect(toStay.body.estimatedMinutes).toBeLessThan(35);
    expect((await call('PATCH', at(`/tasks/${t.id}/type`), manager, { type: 'CLEANING_STAYOVER' })).status).toBe(400);

    const back = await call('PATCH', at(`/tasks/${t.id}/type`), manager, { type: 'CLEANING_CHECKOUT' });
    expect(back.body).toMatchObject({ type: 'CLEANING_CHECKOUT', title: 'Checkout Clean – Rm 905', room: { status: 'CHECKOUT_PENDING' } });
    const history = await prisma.taskHistory.findMany({ where: { taskId: t.id, event: 'TASK_TYPE_CHANGED' }, orderBy: { createdAt: 'asc' } });
    expect(history.map(h => h.notes)).toEqual(['Changed from check-out clean to stayover clean: Guest extended two nights', 'Changed from stayover clean to check-out clean']);

    await prisma.task.update({ where: { id: t.id }, data: { status: 'IN_PROGRESS' } });
    expect((await call('PATCH', at(`/tasks/${t.id}/type`), manager, { type: 'CLEANING_STAYOVER' })).status).toBe(400);
    expect((await call('PATCH', at(`/tasks/${t.id}/type`), manager, { type: 'CLEANING_DEEP' })).status).toBe(400);
  });
});

describe('shift capacity and room-by-room times', () => {
  const at = (path = '') => `/api/properties/${propId}${path}`;
  const localDate = (plusDays = 0) => {
    const d = new Date(Date.now() + plusDays * 86_400_000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  };
  const hk = async (name: string, dates: string[]) => {
    const e = await prisma.employee.create({ data: { organizationId: orgId, propertyId: propId, firstName: name, lastName: 'Cap', department: 'HOUSEKEEPING', jobRole: 'Housekeeper', status: 'ACTIVE' } as any });
    for (const d of dates) await prisma.schedule.create({ data: { propertyId: propId, employeeId: e.id, date: new Date(d + 'T00:00:00.000Z'), shiftStart: new Date(d + 'T14:00:00.000Z'), shiftEnd: new Date(d + 'T22:30:00.000Z') } as any });
    return e;
  };
  let floor1: string, floor2: string, king: string, dbl: string, suite: string;

  beforeAll(async () => {
    // only this scenario's rooms may need cleaning
    await prisma.room.updateMany({ where: { propertyId: propId }, data: { status: 'CLEAN_VACANT' } });
    await prisma.task.updateMany({ where: { propertyId: propId, status: { in: ['PENDING', 'ASSIGNED'] } }, data: { status: 'CANCELLED' } });
    floor1 = (await prisma.floor.create({ data: { propertyId: propId, number: 1, name: 'Floor 1' } })).id;
    floor2 = (await prisma.floor.create({ data: { propertyId: propId, number: 2, name: 'Floor 2' } })).id;
    const type = (code: string, name: string, description: string) => prisma.roomType.create({ data: { propertyId: propId, code, name, description } }).then(t => t.id);
    king = await type('CK', 'King', '1 King Bed');
    dbl = await type('CD', 'Double Queen', '2 Queen Beds');
    suite = await type('CS', 'Junior Suite', 'Junior Suite');
  });

  it('times each job by bed type and jacuzzi, assigns it, and reports capacity', async () => {
    const today = localDate();
    const ann = await hk('Ann', [today]);
    const bea = await hk('Bea', [today]);
    const mk = (number: string, roomTypeId: string, floorId: string, extra: object = {}) => prisma.room.create({ data: { propertyId: propId, number, roomTypeId, floorId, status: 'CHECKOUT_PENDING', ...extra } as any });
    const r1 = await mk('401', king, floor1), r2 = await mk('402', dbl, floor1), r3 = await mk('403', suite, floor1), r4 = await mk('404', king, floor2, { hasJacuzzi: true });

    const gen = await call('POST', at(`/tasks/generate-daily?autoAssign=true&date=${today}`), manager);
    expect(gen.status).toBe(201);
    expect(gen.body.capacity).toMatchObject({ activeMinutesPerHousekeeper: 420, deferredStayovers: [], overtimeMinutes: 0, overtimeHousekeepers: [] });
    const jobs = await prisma.task.findMany({ where: { propertyId: propId, roomId: { in: [r1.id, r2.id, r3.id, r4.id] }, status: { not: 'CANCELLED' } } });
    const minutes = Object.fromEntries(jobs.map(j => [j.roomId, j.estimatedMinutes]));
    expect(minutes).toEqual({ [r1.id]: 30, [r2.id]: 35, [r3.id]: 33, [r4.id]: 45 });
    expect(jobs.every(j => j.assignedEmployeeId === ann.id || j.assignedEmployeeId === bea.id)).toBe(true);

    const stay = async (number: string, employeeId: string, extra: object, history?: string) => {
      const r = await mk(number, king, floor1, { status: 'OCCUPIED_SERVICE_REQUIRED' });
      const t = await prisma.task.create({ data: { propertyId: propId, roomId: r.id, type: 'CLEANING_STAYOVER', title: `Stayover Service – Rm ${number}`, estimatedMinutes: 18, assignedEmployeeId: employeeId, scheduledFor: new Date(today + 'T00:00:00.000Z'), ...extra } as any });
      if (history) await prisma.taskHistory.create({ data: { taskId: t.id, event: 'TASK_SKIPPED', notes: history } as any });
      return t;
    };
    const before = (await call('GET', at(`/tasks/capacity?date=${today}`), manager)).body;
    const personBefore = before.housekeepers.find((h: any) => h.id === ann.id);
    await stay('411', ann.id, { status: 'COMPLETED', serviceProvided: 'TOWELS_ONLY' });
    await stay('412', ann.id, { status: 'CANCELLED' }, 'Not done by housekeeper: Do not disturb');
    await stay('413', ann.id, { status: 'COMPLETED', serviceProvided: 'FULL_SERVICE' });
    await stay('414', ann.id, { status: 'CANCELLED' }, 'Not completed - skipped by supervisor');
    const after = (await call('GET', at(`/tasks/capacity?date=${today}`), manager)).body;
    const person = after.housekeepers.find((h: any) => h.id === ann.id);
    expect(person.committedMinutes - personBefore.committedMinutes).toBe(39);
    expect(person.freedMinutes).toBe(22);
    expect(person.doneMinutes).toBe(39);
    expect(person.limitMinutes).toBe(420);
    expect(after.canTakeMore.length).toBeGreaterThan(0);
  });

  it('keeps every check-out when the day does not fit, and flags the overtime', async () => {
    const tomorrow = localDate(1);
    await prisma.room.updateMany({ where: { propertyId: propId }, data: { status: 'CLEAN_VACANT' } });
    const solo = await hk('Cy', [tomorrow]);
    for (let i = 0; i < 16; i++) await prisma.room.create({ data: { propertyId: propId, number: `5${String(i).padStart(2, '0')}`, roomTypeId: king, floorId: floor1, status: 'CHECKOUT_PENDING' } as any });
    const gen = await call('POST', at(`/tasks/generate-daily?autoAssign=true&date=${tomorrow}`), manager);
    expect(gen.status).toBe(201);
    expect(gen.body.checkout).toBe(16);
    expect(gen.body.capacity).toMatchObject({ overtimeMinutes: 60, overtimeHousekeepers: ['Cy Cap'], deferredStayovers: [] });
    const jobs = await prisma.task.findMany({ where: { propertyId: propId, type: 'CLEANING_CHECKOUT', status: 'ASSIGNED', assignedEmployeeId: solo.id, scheduledFor: new Date(tomorrow + 'T00:00:00.000Z') } });
    expect(jobs).toHaveLength(16);
    const cap = (await call('GET', at(`/tasks/capacity?date=${tomorrow}`), manager)).body;
    expect(cap.housekeepers.find((h: any) => h.id === solo.id)).toMatchObject({ status: 'OVER', overMinutes: 60, committedMinutes: 480 });
  });

  it('goes by the recorded bed setup and features of the room type, not by its old description', async () => {
    const today = localDate(2);
    await prisma.room.updateMany({ where: { propertyId: propId }, data: { status: 'CLEAN_VACANT' } });
    await hk('Dee', [today]);
    const rm1 = await prisma.roomType.create({ data: { propertyId: propId, code: 'RM1T', name: 'Pet Friendly Double Queen', description: '1 Bed Standard', bedConfiguration: '2 Queen', features: ['PET_FRIENDLY'] } });
    const snk2 = await prisma.roomType.create({ data: { propertyId: propId, code: 'SNK2T', name: 'King Jacuzzi Suite', description: '1 king bed with jacuzzi', bedConfiguration: '1 King', features: ['JACUZZI'] } });
    const snq3 = await prisma.roomType.create({ data: { propertyId: propId, code: 'SNQ3T', name: 'Triple Queen Suite', description: '3 queen beds', bedConfiguration: '3 Queen', features: [] } });
    const a = await prisma.room.create({ data: { propertyId: propId, number: '601', roomTypeId: rm1.id, floorId: floor1, status: 'CHECKOUT_PENDING' } as any });
    const b = await prisma.room.create({ data: { propertyId: propId, number: '602', roomTypeId: snk2.id, floorId: floor1, status: 'CHECKOUT_PENDING' } as any });
    const c = await prisma.room.create({ data: { propertyId: propId, number: '603', roomTypeId: snq3.id, floorId: floor1, status: 'CHECKOUT_PENDING' } as any });
    expect((await call('POST', at(`/tasks/generate-daily?autoAssign=true&date=${today}`), manager)).status).toBe(201);
    const jobs = await prisma.task.findMany({ where: { propertyId: propId, roomId: { in: [a.id, b.id, c.id] }, status: { not: 'CANCELLED' } } });
    const minutes = Object.fromEntries(jobs.map(j => [j.roomId, j.estimatedMinutes]));
    expect(minutes).toEqual({ [a.id]: 35, [b.id]: 45, [c.id]: 35 });
  });

  it('lets a manager list and change room types, and refuses bad input and staff', async () => {
    const list = await call('GET', at('/room-types'), manager);
    expect(list.status).toBe(200);
    const type = list.body.find((t: any) => t.code === 'RM1T');
    expect(type).toMatchObject({ bedConfiguration: '2 Queen', features: ['PET_FRIENDLY'], bed: 'DOUBLE', rooms: 1 });
    const ok = await call('PATCH', at(`/room-types/${type.id}`), manager, { bedConfiguration: '1 King', features: ['PET_FRIENDLY', 'ACCESSIBLE'] });
    expect(ok.body).toMatchObject({ bedConfiguration: '1 King', features: ['PET_FRIENDLY', 'ACCESSIBLE'], bed: 'KING' });
    expect((await call('PATCH', at(`/room-types/${type.id}`), manager, { bedConfiguration: 'lots of beds' })).status).toBe(400);
    expect((await call('PATCH', at(`/room-types/${type.id}`), manager, { features: ['SPA'] })).status).toBe(400);
    expect((await call('PATCH', at(`/room-types/${type.id}`), manager, { features: ['JACUZZI', 'JACUZZI'] })).status).toBe(400);
    expect((await call('PATCH', at(`/room-types/${type.id}`), manager, { bedConfiguration: null })).body.bedConfiguration).toBeNull();
    expect((await call('PATCH', at('/room-types/not-a-real-id'), manager, { features: [] })).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { propertyId: propId, action: 'ROOM_TYPE_CHANGED' } })).toBe(2);
    for (const token of [housekeeper, technician]) {
      expect((await call('GET', at('/room-types'), token)).status).toBe(403);
      expect((await call('PATCH', at(`/room-types/${type.id}`), token, { features: [] })).status).toBe(403);
    }
  });

  it('turns paid rest breaks on and off, validates the numbers, and records the change', async () => {
    const saved = await call('PUT', at('/tasks/timing'), manager, { restBreaks: true, completeKing: 27 });
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toMatchObject({ restBreaks: true, completeKing: 27, checkoutKing: 30 });
    expect((await call('GET', at(`/tasks/capacity?date=${localDate(1)}`), manager)).body.activeMinutesPerHousekeeper).toBe(390);
    expect((await call('PUT', at('/tasks/timing'), manager, { checkoutKing: 3 })).status).toBe(400);
    expect((await call('PUT', at('/tasks/timing'), manager, { checkoutKing: 'lots' })).status).toBe(400);
    expect((await call('PUT', at('/tasks/timing'), manager, { restBreaks: 'yes' })).status).toBe(400);
    expect((await call('PUT', at('/tasks/timing'), manager, { restBreaks: false, completeKing: 25 })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { propertyId: propId, action: 'ROOM_TIMING_CHANGED' } })).toBe(2);
  });

  it('refuses the capacity view and timing settings to staff logins', async () => {
    for (const token of [housekeeper, technician]) {
      expect((await call('GET', at('/tasks/capacity'), token)).status).toBe(403);
      expect((await call('GET', at('/tasks/timing'), token)).status).toBe(403);
      expect((await call('PUT', at('/tasks/timing'), token, { partial: 1 })).status).toBe(403);
    }
  });
});

describe('guest history and same-guest answers', () => {
  const at = (path: string) => `/api/properties/${propId}/reservations/history/${path}`;
  const d = (x: string) => new Date(x + 'T00:00:00Z');
  const hist = (confirmationNumber: string, guestName: string, roomNumber: string, arrive: string, depart: string, memberHash: string | null = null) =>
    ({ propertyId: propId, confirmationNumber, guestName, nameKey: guestName.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' '), memberHash, roomNumber, roomTypeCode: 'NK1', arrive: d(arrive), depart: d(depart), nights: 1 });

  it('lists same-room hand-overs for a manager with names shortened, and keeps staff out', async () => {
    await prisma.guestStayHistory.createMany({ data: [
      hist(`GH${RUN}A`, 'Test, Alex', 'GH1', '2026-11-01', '2026-11-02'),
      hist(`GH${RUN}B`, 'TEST, ALEX', 'GH1', '2026-11-02', '2026-11-03'),
      hist(`GH${RUN}C`, 'Other, Sam', 'GH1', '2026-11-03', '2026-11-04'),
    ] });
    const pairs = await call('GET', at('pairs'), manager);
    expect(pairs.status).toBe(200);
    expect(pairs.body).toHaveLength(1);
    expect(pairs.body[0]).toMatchObject({ roomNumber: 'GH1', departingName: 'Test, A.', arrivingName: 'TEST, A.', level: 'LIKELY', decision: null });
    expect(JSON.stringify(pairs.body)).not.toContain('Alex');
    const summary = await call('GET', at('summary'), manager);
    expect(summary.body).toMatchObject({ stays: 3, backToBackPairs: 1, unanswered: 1 });
    for (const token of [housekeeper, technician]) {
      expect((await call('GET', at('pairs'), token)).status).toBe(403);
      expect((await call('GET', at('summary'), token)).status).toBe(403);
      expect((await call('PUT', at('decision'), token, { departingConfirm: `GH${RUN}A`, arrivingConfirm: `GH${RUN}B`, decision: 'SAME' })).status).toBe(403);
    }
    expect((await call('GET', at('pairs'))).status).toBe(401);
  });

  it('rejects bad answers, and stays that are not back to back in one room', async () => {
    const A = `GH${RUN}A`, B = `GH${RUN}B`, C = `GH${RUN}C`;
    expect((await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: B, decision: 'MAYBE' })).status).toBe(400);
    expect((await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: 'x y', decision: 'SAME' })).status).toBe(400);
    expect((await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: `NOPE${RUN}`, decision: 'SAME' })).status).toBe(404);
    expect((await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: C, decision: 'SAME' })).status).toBe(400);
    expect(await prisma.guestLinkDecision.count({ where: { propertyId: propId } })).toBe(0);
  });

  it('remembers the answer, and only joins the reservations when told they are the same guest', async () => {
    const A = `GH${RUN}A`, B = `GH${RUN}B`;
    const room = await prisma.room.create({ data: { propertyId: propId, number: 'GH1' } as any });
    const ra = await prisma.reservation.create({ data: { propertyId: propId, roomId: room.id, guestName: 'Test, Alex', confirmationNumber: A, checkIn: d('2026-11-01'), checkOut: d('2026-11-02'), status: 'CHECKED_OUT' } });
    const rb = await prisma.reservation.create({ data: { propertyId: propId, roomId: room.id, guestName: 'TEST, ALEX', confirmationNumber: B, checkIn: d('2026-11-02'), checkOut: d('2026-11-03'), status: 'CHECKED_OUT' } });
    expect((await prisma.reservation.findUnique({ where: { id: rb.id } }))!.linkedReservationId).toBeNull();

    const same = await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: B, decision: 'SAME' });
    expect(same.status).toBe(200);
    expect(same.body).toMatchObject({ decision: 'SAME', appliedToReservations: true });
    expect(await prisma.reservation.findUnique({ where: { id: rb.id } })).toMatchObject({ linkedReservationId: ra.id, backToBackVerified: true });
    expect((await call('GET', at('pairs'), manager)).body).toHaveLength(0);
    expect((await call('GET', at('pairs?open=false'), manager)).body[0]).toMatchObject({ decision: 'SAME' });

    const diff = await call('PUT', at('decision'), manager, { departingConfirm: A, arrivingConfirm: B, decision: 'DIFFERENT' });
    expect(diff.body.decision).toBe('DIFFERENT');
    expect(await prisma.reservation.findUnique({ where: { id: rb.id } })).toMatchObject({ linkedReservationId: null, backToBackVerified: false });
    expect(await prisma.guestLinkDecision.count({ where: { propertyId: propId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { propertyId: propId, action: 'GUEST_LINK_DECIDED' } })).toBe(2);
  });

  it('lets today\'s report move a stay, keeps older lists from overwriting it, and drops cancellations', async () => {
    const confirm = `GH${RUN}R`;
    const report = (roomNumber: string, cancelled: string[] = []): ParsedSummary => ({
      kind: 'GUEST_LIST', hotel: null, generatedAtUtc: null, warnings: [], cancelled,
      rows: cancelled.length ? [] : [{ guestName: 'Test, Robin', arrive: '2026-12-01', depart: '2026-12-02', nights: 1, rooms: 1, roomType: 'NK1', adults: 1, children: 0, confirmNumber: confirm, itineraryNumber: null, roomNumber, stage: null }],
    });
    const storedRoom = async () => (await prisma.guestStayHistory.findFirst({ where: { propertyId: propId, confirmationNumber: confirm } }))?.roomNumber ?? null;

    await recordHistory(prisma, propId, report('GH7'));
    await recordHistory(prisma, propId, report('GH8'));
    expect(await storedRoom()).toBe('GH7');
    await recordHistory(prisma, propId, report('GH8'), { refresh: true });
    expect(await storedRoom()).toBe('GH8');
    await recordHistory(prisma, propId, report('GH8', [confirm]));
    expect(await storedRoom()).toBeNull();
  });

  it('needs a real PDF to import, and refuses a missing or fake file', async () => {
    for (const step of ['preview', 'commit']) {
      const none = await fetch(base + at(step), { method: 'POST', headers: { Authorization: `Bearer ${manager}` } });
      expect(none.status).toBe(400);
      const fd = new FormData();
      fd.append('file', new Blob(['not a pdf at all'], { type: 'application/pdf' }), 'x.pdf');
      const fake = await fetch(base + at(step), { method: 'POST', headers: { Authorization: `Bearer ${manager}` }, body: fd });
      expect(fake.status).toBe(400);
    }
  });
});

describe('signing up a new hotel', () => {
  it('is closed unless the server was deliberately opened', async () => {
    process.env.ALLOW_REGISTRATION = 'false';
    try {
      const res = await call('POST', '/api/auth/register', undefined, { organizationName: `ZZ ACCESS ${RUN} closed`, firstName: 'N', lastName: 'O', email: `closed-${RUN}@example.test`, password: PASSWORD });
      expect(res.status).toBe(403);
      expect((await call('GET', '/api/auth/registration')).body).toEqual({ open: false });
      expect(await prisma.user.count({ where: { email: `closed-${RUN}@example.test` } })).toBe(0);
    } finally {
      process.env.ALLOW_REGISTRATION = 'true';
    }
  });
});

describe('saving records accepts only the listed fields', () => {
  const at = (path: string) => `/api/properties/${propId}/${path}`;

  it('cannot be used to create accounts or reach other records', async () => {
    const sneaky = { create: { email: `sneaky-${RUN}@example.test`, passwordHash: 'x', firstName: 'S', lastName: 'N', role: 'PLATFORM_ADMIN' } };
    expect((await call('PATCH', '/api/organization', manager, { users: sneaky })).status).toBe(400);
    expect((await call('PATCH', '/api/organization', manager, { plan: 'ENTERPRISE' })).status).toBe(400);
    expect(await prisma.user.count({ where: { email: `sneaky-${RUN}@example.test` } })).toBe(0);

    const nested = { update: { organization: { update: { users: sneaky } } } };
    const building = await call('POST', at('buildings'), manager, { name: 'Main', code: 'MAIN' });
    expect(building.status).toBe(201);
    expect((await call('PATCH', at(`buildings/${building.body.id}`), manager, { property: nested })).status).toBe(400);
    expect((await call('PATCH', at(`buildings/${building.body.id}`), manager, { propertyId: 'elsewhere' })).status).toBe(400);
    const floor = await call('POST', at('floors'), manager, { name: 'First', number: 1, buildingId: building.body.id });
    expect(floor.status).toBe(201);
    expect((await call('PATCH', at(`floors/${floor.body.id}`), manager, { property: nested })).status).toBe(400);
    expect((await call('POST', at('floors'), manager, { name: 'Other', number: 2, buildingId: 'not-ours' })).status).toBe(400);
    expect((await call('POST', at('reservations'), manager, { guestName: 'G', roomId: 'not-ours', checkIn: '2027-01-01', checkOut: '2027-01-02' })).status).toBe(400);

    const room = await prisma.room.create({ data: { propertyId: propId, number: '101' } as any });
    const res = await call('POST', at('reservations'), manager, { guestName: 'Guest', roomId: room.id, checkIn: '2027-01-01', checkOut: '2027-01-02' });
    expect(res.status).toBe(201);
    expect((await call('PATCH', at(`reservations/${res.body.id}`), manager, { notes: 'late arrival' })).status).toBe(200);
    expect((await call('PATCH', at(`reservations/${res.body.id}`), manager, { property: nested })).status).toBe(400);
    expect((await call('PATCH', at(`reservations/${res.body.id}`), manager, { roomId: 'not-ours' })).status).toBe(400);
  });
});
