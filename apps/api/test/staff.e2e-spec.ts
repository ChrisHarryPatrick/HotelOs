process.env.ALLOW_REGISTRATION = 'true';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDays, todayIn, zonedToUtc } from '../src/staff/dates';

jest.setTimeout(180_000);

const RUN = Math.random().toString(36).slice(2, 8);
const GOOD_PASSWORD = 'Sparkling-Rooms-2026';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);

let app: INestApplication;
let prisma: PrismaService;
let base: string;
const orgIds: string[] = [];

async function call(method: string, path: string, opts: { token?: string; json?: any; form?: FormData } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
  if (opts.form) body = opts.form;
  const res = await fetch(base + '/api' + path, { method, headers, body });
  const raw = Buffer.from(await res.arrayBuffer());
  let parsed: any = null;
  if ((res.headers.get('content-type') ?? '').includes('json')) parsed = JSON.parse(raw.toString() || 'null');
  return { status: res.status, body: parsed, raw, headers: res.headers };
}
const photoForm = (fields: Record<string, string>, files: Buffer[] = [JPEG], name = 'a.jpg') => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  files.forEach(b => f.append('photos', new Blob([new Uint8Array(b)]), name));
  return f;
};

describe('housekeeper and maintenance profiles', () => {
  let ownerA: string, ownerB: string;
  let propA: string, propB: string;
  let rooms: Record<string, string> = {};
  let emp: Record<string, string> = {};
  let tasks: Record<string, string> = {};
  let hkToken: string, hk2Token: string, techToken: string, tech2Token: string;
  let hkEmail: string;
  let issueId: string, photoId: string;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as any).port}`;
    prisma = app.get(PrismaService);

    for (const tag of ['a', 'b']) {
      const r = await call('POST', '/auth/register', { json: { organizationName: `ZZ E2E ${RUN} ${tag}`, firstName: 'Test', lastName: tag.toUpperCase(), email: `e2e-${RUN}-${tag}@example.test`, password: GOOD_PASSWORD } });
      expect(r.status).toBe(201);
      if (tag === 'a') ownerA = r.body.accessToken; else ownerB = r.body.accessToken;
    }
    const orgs = await prisma.organization.findMany({ where: { name: { startsWith: `ZZ E2E ${RUN}` } }, select: { id: true, name: true } });
    orgs.forEach(o => orgIds.push(o.id));
    const [orgA, orgB] = ['a', 'b'].map(t => orgs.find(o => o.name.endsWith(` ${t}`))!.id);

    const mkProp = (orgId: string, code: string) => prisma.property.create({ data: { organizationId: orgId, name: `ZZ ${code}`, code, timezone: 'America/Chicago' } as any });
    propA = (await mkProp(orgA, `E2EA${RUN}`)).id;
    propB = (await mkProp(orgB, `E2EB${RUN}`)).id;

    for (const n of ['101', '102', '103']) rooms[n] = (await prisma.room.create({ data: { propertyId: propA, number: n } as any })).id;
    const area = await prisma.area.create({ data: { propertyId: propA, name: 'Lobby', code: 'LOBBY' } as any });
    rooms.lobby = area.id;

    const mkEmp = async (key: string, first: string, department: string) => {
      emp[key] = (await prisma.employee.create({ data: { organizationId: orgA, propertyId: propA, firstName: first, lastName: 'Tester', department, jobRole: department === 'MAINTENANCE' ? 'Technician' : 'Housekeeper', status: 'ACTIVE' } as any })).id;
    };
    await mkEmp('hk', 'Hana', 'HOUSEKEEPING'); await mkEmp('hk2', 'Hugo', 'HOUSEKEEPING');
    await mkEmp('tech', 'Tess', 'MAINTENANCE'); await mkEmp('tech2', 'Tom', 'MAINTENANCE');

    const today = new Date(todayIn('America/Chicago') + 'T00:00:00.000Z');
    const mkTask = async (key: string, room: string, employee: string) => {
      tasks[key] = (await prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_CHECKOUT', status: 'ASSIGNED', title: `Clean ${room}`, roomId: rooms[room], assignedEmployeeId: emp[employee], scheduledFor: today, estimatedMinutes: 35 } as any })).id;
    };
    await mkTask('t103', '103', 'hk'); await mkTask('t101', '101', 'hk'); await mkTask('other', '102', 'hk2');
    await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk, date: today, shiftStart: new Date(today.getTime() + 13 * 3600e3), shiftEnd: new Date(today.getTime() + 21 * 3600e3), status: 'SCHEDULED' } as any });
  });

  afterAll(async () => {
    try {
      if (orgIds.length) {
        await prisma.session.deleteMany({ where: { user: { organizationId: { in: orgIds } } } });
        await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('is clean at the end (checked in the last test)', () => expect(orgIds).toHaveLength(2));

  it('refuses every request without a sign-in', async () => {
    expect((await call('GET', `/properties/${propA}/tasks`)).status).toBe(401);
    expect((await call('GET', `/properties/${propA}/maintenance`)).status).toBe(401);
    expect((await call('GET', `/properties/${propA}/maintenance/x/photos/y`)).status).toBe(401);
  });

  it("keeps one organization out of another's property", async () => {
    for (const path of ['employees', 'tasks', 'maintenance', 'rooms', 'schedules?date=2026-01-01']) {
      expect((await call('GET', `/properties/${propB}/${path}`, { token: ownerA })).status).toBe(404);
    }
    expect((await call('POST', `/properties/${propB}/maintenance`, { token: ownerA, json: { title: 'xxx', description: 'yyy', areaId: 'z' } })).status).toBe(404);
    expect((await call('GET', `/properties/${propA}/employees`, { token: ownerB })).status).toBe(404);
  });

  it('does not let a user create platform admins or staff logins through /users', async () => {
    const mk = (role: string) => call('POST', '/users', { token: ownerA, json: { email: `x-${RUN}-${role}@example.test`, password: GOOD_PASSWORD, firstName: 'X', lastName: 'Y', role } });
    expect((await mk('PLATFORM_ADMIN')).status).toBe(400);
    expect((await mk('HOUSEKEEPER')).status).toBe(400);
    expect((await call('POST', '/users', { token: ownerA, json: { email: 'a@b.test', password: 'short', firstName: 'X', lastName: 'Y', role: 'AUDITOR' } })).status).toBe(400);
    expect((await call('POST', '/users', { token: ownerA, json: { email: `x-${RUN}-g@example.test`, password: GOOD_PASSWORD, firstName: 'X', lastName: 'Y', role: 'FRONT_DESK_MANAGER', isAdmin: true } })).status).toBe(400);
  });

  it('creates logins from the employee record, with a one-time password', async () => {
    hkEmail = `hana-${RUN}@example.test`;
    const r = await call('POST', `/properties/${propA}/employees/${emp.hk}/account`, { token: ownerA, json: { email: hkEmail } });
    expect(r.status).toBe(201);
    expect(r.body.role).toBe('HOUSEKEEPER');
    expect(r.body.temporaryPassword).toHaveLength(12);
    (global as any).__hkTemp = r.body.temporaryPassword;

    expect((await call('POST', `/properties/${propA}/employees/${emp.hk}/account`, { token: ownerA, json: { email: `other-${RUN}@example.test` } })).status).toBe(409);
    expect((await call('POST', `/properties/${propA}/employees/${emp.hk2}/account`, { token: ownerA, json: { email: hkEmail } })).status).toBe(409);

    const t = await call('POST', `/properties/${propA}/employees/${emp.tech}/account`, { token: ownerA, json: { email: `tess-${RUN}@example.test` } });
    expect(t.body.role).toBe('MAINTENANCE_EMPLOYEE');
    (global as any).__techTemp = t.body.temporaryPassword;
    const hk2 = await call('POST', `/properties/${propA}/employees/${emp.hk2}/account`, { token: ownerA, json: { email: `hugo-${RUN}@example.test` } });
    const tech2 = await call('POST', `/properties/${propA}/employees/${emp.tech2}/account`, { token: ownerA, json: { email: `tom-${RUN}@example.test` } });
    (global as any).__hk2Temp = hk2.body.temporaryPassword; (global as any).__tech2Temp = tech2.body.temporaryPassword;

    const list = await call('GET', `/properties/${propA}/employees`, { token: ownerA });
    const hana = list.body.find((e: any) => e.id === emp.hk);
    expect(hana.account).toMatchObject({ email: hkEmail, status: 'active', mustChangePassword: true });
    expect(JSON.stringify(list.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('forces a new password before anything else', async () => {
    const login = await call('POST', '/auth/login', { json: { email: hkEmail, password: (global as any).__hkTemp } });
    expect(login.status).toBe(200);
    const tok = login.body.accessToken;
    const me = await call('GET', '/auth/me', { token: tok });
    expect(me.body).toMatchObject({ role: 'HOUSEKEEPER', mustChangePassword: true, employeeId: emp.hk, propertyId: propA });
    expect(me.body.passwordHash).toBeUndefined();

    const blocked = await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: tok });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    expect((await call('POST', '/auth/change-password', { token: tok, json: { currentPassword: 'wrong-wrong-1', newPassword: GOOD_PASSWORD } })).status).toBe(401);
    expect((await call('POST', '/auth/change-password', { token: tok, json: { currentPassword: (global as any).__hkTemp, newPassword: 'short1' } })).status).toBe(400);
    expect((await call('POST', '/auth/change-password', { token: tok, json: { currentPassword: (global as any).__hkTemp, newPassword: 'onlyletterspassword' } })).status).toBe(400);
    const ok = await call('POST', '/auth/change-password', { token: tok, json: { currentPassword: (global as any).__hkTemp, newPassword: GOOD_PASSWORD } });
    expect(ok.status).toBe(200);
    hkToken = ok.body.accessToken;
    expect((await call('GET', '/auth/me', { token: hkToken })).body.mustChangePassword).toBe(false);
  });

  async function readyLogin(email: string, temp: string) {
    const l = await call('POST', '/auth/login', { json: { email, password: temp } });
    const c = await call('POST', '/auth/change-password', { token: l.body.accessToken, json: { currentPassword: temp, newPassword: GOOD_PASSWORD } });
    expect(c.status).toBe(200);
    return c.body.accessToken as string;
  }

  it('lets the other staff finish their first sign-in', async () => {
    techToken = await readyLogin(`tess-${RUN}@example.test`, (global as any).__techTemp);
    hk2Token = await readyLogin(`hugo-${RUN}@example.test`, (global as any).__hk2Temp);
    tech2Token = await readyLogin(`tom-${RUN}@example.test`, (global as any).__tech2Temp);
  });

  it('keeps staff out of management routes and managers out of staff routes', async () => {
    for (const [m, p] of [['GET', `/properties/${propA}/employees`], ['GET', `/properties/${propA}/tasks`], ['GET', `/properties/${propA}/rooms`], ['GET', '/users'], ['POST', `/properties/${propA}/tasks/generate-daily`], ['GET', `/properties/${propA}/maintenance`], ['GET', '/organization']] as const) {
      expect((await call(m, p, { token: hkToken })).status).toBe(403);
      expect((await call(m, p, { token: techToken })).status).toBe(403);
    }
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: hkToken })).status).toBe(403);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: techToken })).status).toBe(403);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: ownerA })).status).toBe(403);
    expect((await call('POST', `/properties/${propA}/employees/${emp.hk}/account`, { token: hkToken, json: { email: 'z@z.test' } })).status).toBe(403);
  });

  it("shows a housekeeper only their own rooms, in room order, without guest data", async () => {
    const r = await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: hkToken });
    expect(r.status).toBe(200);
    expect(r.body.tasks.map((t: any) => t.room.number)).toEqual(['101', '103']);
    expect(r.body.summary).toMatchObject({ total: 2, done: 0, remainingMinutes: 70 });
    expect(r.body.shift).toBeTruthy();
    expect(JSON.stringify(r.body)).not.toMatch(/reservation|guest|assignedEmployee/i);
    const other = await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: hk2Token });
    expect(other.body.tasks.map((t: any) => t.room.number)).toEqual(['102']);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/day?date=2026-13-45`, { token: hkToken })).status).toBe(400);
  });

  it('only lets a housekeeper work their own tasks', async () => {
    const p = `/properties/${propA}/my/housekeeping/tasks`;
    expect((await call('PATCH', `${p}/${tasks.other}/start`, { token: hkToken })).status).toBe(404);
    expect((await call('PATCH', `${p}/${tasks.other}/complete`, { token: hkToken, json: {} })).status).toBe(404);
    expect((await call('PATCH', `${p}/${tasks.t101}/complete`, { token: hkToken, json: {} })).status).toBe(400);
    expect((await call('PATCH', `${p}/${tasks.t101}/start`, { token: hkToken })).status).toBe(200);
    const done = await call('PATCH', `${p}/${tasks.t101}/complete`, { token: hkToken, json: { notes: 'Low on towels' } });
    expect(done.status).toBe(200);
    expect((await prisma.room.findUnique({ where: { id: rooms['101'] } }))!.status).toBe('CLEAN_AWAITING_INSPECTION');
    expect((await call('PATCH', `${p}/${tasks.t101}/complete`, { token: hkToken, json: {} })).status).toBe(400);
    expect((await call('PATCH', `${p}/${tasks.t103}/skip`, { token: hkToken, json: { reason: 'BECAUSE' } })).status).toBe(400);
    expect((await call('PATCH', `${p}/${tasks.t103}/skip`, { token: hkToken, json: { reason: 'DO_NOT_DISTURB', note: 'sign on door' } })).status).toBe(200);
    const hist = await prisma.taskHistory.findMany({ where: { taskId: tasks.t103 } });
    expect(hist.some(h => h.event === 'TASK_SKIPPED' && /Do not disturb/.test(h.notes ?? ''))).toBe(true);
  });

  it('lets a housekeeper have several rooms in progress at once', async () => {
    const p = `/properties/${propA}/my/housekeeping/tasks`;
    const made: { id: string; roomId: string }[] = [];
    try {
      for (const number of ['M1', 'M2']) {
        const room = await prisma.room.create({ data: { propertyId: propA, number, status: 'DIRTY_VACANT' } as any });
        const task = await prisma.task.create({ data: { propertyId: propA, roomId: room.id, type: 'CLEANING_CHECKOUT', title: `Clean ${number}`, status: 'ASSIGNED', assignedEmployeeId: emp.hk, scheduledFor: new Date() } as any });
        made.push({ id: task.id, roomId: room.id });
      }
      for (const t of made) expect((await call('PATCH', `${p}/${t.id}/start`, { token: hkToken })).status).toBe(200);
      expect(await prisma.task.count({ where: { id: { in: made.map(t => t.id) }, status: 'IN_PROGRESS' } })).toBe(2);
      expect((await call('PATCH', `${p}/${made[0].id}/start`, { token: hkToken })).status).toBe(400);
      expect((await call('PATCH', `${p}/${made[1].id}/complete`, { token: hkToken, json: {} })).status).toBe(200);
      expect((await prisma.task.findUnique({ where: { id: made[0].id } }))!.status).toBe('IN_PROGRESS');
    } finally {
      await prisma.task.deleteMany({ where: { id: { in: made.map(t => t.id) } } });
      await prisma.room.deleteMany({ where: { id: { in: made.map(t => t.roomId) } } });
    }
  });

  it('lets a housekeeper stop a started room with a reason, and keeps the time already worked', async () => {
    const p = `/properties/${propA}/my/housekeeping/tasks`;
    const room = await prisma.room.create({ data: { propertyId: propA, number: 'S1', status: 'DIRTY_VACANT' } as any });
    const task = await prisma.task.create({ data: { propertyId: propA, roomId: room.id, type: 'CLEANING_CHECKOUT', title: 'Clean S1', status: 'ASSIGNED', assignedEmployeeId: emp.hk, scheduledFor: new Date() } as any });
    const stop = (json: object, token = hkToken) => call('PATCH', `${p}/${task.id}/stop`, { token, json });
    const back = (min: number) => prisma.task.update({ where: { id: task.id }, data: { startedAt: new Date(Date.now() - min * 60_000) } });
    const roomNow = async () => (await prisma.room.findUnique({ where: { id: room.id } }))!.status;
    try {
      expect((await stop({ reason: 'GUEST_IN_ROOM' })).status).toBe(400);
      await call('PATCH', `${p}/${task.id}/start`, { token: hkToken });
      expect(await roomNow()).toBe('CLEANING_IN_PROGRESS');
      expect((await stop({ reason: 'BORED' })).status).toBe(400);
      expect((await stop({ reason: 'OTHER' })).status).toBe(400);
      expect((await stop({ reason: 'GUEST_IN_ROOM' }, techToken)).status).toBe(403);
      await back(12);
      expect((await stop({ reason: 'GUEST_IN_ROOM', note: 'back at 2' })).status).toBe(200);
      expect(await prisma.task.findUnique({ where: { id: task.id } })).toMatchObject({ status: 'ASSIGNED', startedAt: null, actualMinutes: 12 });
      expect(await roomNow()).toBe('DIRTY_VACANT');

      const list = await call('GET', `/properties/${propA}/tasks`, { token: ownerA });
      expect(list.body.find((t: any) => t.id === task.id).history[0].notes).toBe('Stopped after 12 min: Guest is in the room - back at 2');
      expect(await prisma.auditLog.count({ where: { action: 'TASK_STOPPED', resourceId: task.id } })).toBe(1);

      await call('PATCH', `${p}/${task.id}/start`, { token: hkToken });
      await back(30);
      expect((await stop({ reason: 'STARTED_BY_MISTAKE' })).status).toBe(200);
      expect((await prisma.task.findUnique({ where: { id: task.id } }))!.actualMinutes).toBe(12);

      await call('PATCH', `${p}/${task.id}/start`, { token: hkToken });
      await back(20);
      expect((await call('PATCH', `${p}/${task.id}/complete`, { token: hkToken, json: {} })).status).toBe(200);
      expect((await prisma.task.findUnique({ where: { id: task.id } }))!.actualMinutes).toBe(32);
      expect((await stop({ reason: 'GUEST_IN_ROOM' })).status).toBe(400);
    } finally {
      await prisma.task.delete({ where: { id: task.id } });
      await prisma.room.delete({ where: { id: room.id } });
    }
  });

  it('keeps guest damage apart from ordinary repairs', async () => {
    const send = async (title: string, damage?: string) => {
      const fd = new FormData();
      fd.append('title', title); fd.append('description', 'Seen while cleaning'); fd.append('roomId', rooms['101']);
      if (damage !== undefined) fd.append('isGuestDamage', damage);
      const r = await fetch(`${base}/api/properties/${propA}/my/housekeeping/issues`, { method: 'POST', headers: { Authorization: `Bearer ${hkToken}` }, body: fd });
      return { status: r.status, body: (await r.json()) as any };
    };
    const damage = await send('Cracked TV screen', 'true');
    const repair = await send('Dripping tap');
    expect([damage.status, repair.status]).toEqual([201, 201]);
    expect([damage.body.isGuestDamage, repair.body.isGuestDamage]).toEqual([true, false]);
    const note = (await call('GET', `/properties/${propA}/notifications`, { token: ownerA })).body.items.find((i: any) => i.title.includes('Cracked TV'));
    expect(note.title).toMatch(/^Guest damage reported/);
    const fixed = await call('PATCH', `/properties/${propA}/maintenance/${damage.body.id}`, { token: ownerA, json: { isGuestDamage: false } });
    expect(fixed.body.isGuestDamage).toBe(false);
    await prisma.maintenanceReport.deleteMany({ where: { id: { in: [damage.body.id, repair.body.id] } } });
  });

  it('applies an action saved on a phone once, with the time it really happened', async () => {
    const p = `/properties/${propA}/my/housekeeping/tasks`;
    const room = await prisma.room.create({ data: { propertyId: propA, number: 'Q1', status: 'DIRTY_VACANT' } as any });
    const task = await prisma.task.create({ data: { propertyId: propA, roomId: room.id, type: 'CLEANING_CHECKOUT', title: 'Clean Q1', status: 'ASSIGNED', assignedEmployeeId: emp.hk, scheduledFor: new Date() } as any });
    const phone = (path: string, id: string, ageMin: number) => fetch(`${base}/api${p}/${task.id}/${path}`, { method: 'PATCH', headers: { Authorization: `Bearer ${hkToken}`, 'Content-Type': 'application/json', 'X-Client-Action': id, 'X-Action-Age-Ms': String(ageMin * 60_000) }, body: '{}' });
    try {
      expect((await phone('start', 'aaaaaaaaaaaaaaaa0001', 40)).status).toBe(200);
      const again = await phone('start', 'aaaaaaaaaaaaaaaa0001', 40);
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({ duplicate: true });
      expect((await phone('complete', 'aaaaaaaaaaaaaaaa0002', 10)).status).toBe(200);
      expect((await phone('complete', 'aaaaaaaaaaaaaaaa0002', 10)).status).toBe(200);
      const done = (await prisma.task.findUnique({ where: { id: task.id } }))!;
      expect(done.actualMinutes).toBe(30);
      expect(Date.now() - done.completedAt!.getTime()).toBeGreaterThan(9 * 60_000);
      expect(await prisma.taskHistory.count({ where: { taskId: task.id, event: 'TASK_STARTED' } })).toBe(1);
      expect(await prisma.taskHistory.count({ where: { taskId: task.id, event: 'TASK_COMPLETED' } })).toBe(1);
      expect((await phone('start', 'aaaaaaaaaaaaaaaa0003', 0)).status).toBe(400);
      expect((await phone('start', 'aaaaaaaaaaaaaaaa0003', 0)).status).toBe(400);
    } finally {
      await prisma.task.delete({ where: { id: task.id } });
      await prisma.room.delete({ where: { id: room.id } });
    }
  });

  it('records finished rooms in the history and shows the week schedule', async () => {
    const h = await call('GET', `/properties/${propA}/my/housekeeping/history?days=30`, { token: hkToken });
    expect(h.status).toBe(200);
    expect(h.body.items.map((i: any) => i.room.number)).toEqual(['101']);
    expect(h.body.summary.rooms).toBe(1);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/history`, { token: hk2Token })).body.summary.rooms).toBe(0);
    const s = await call('GET', `/properties/${propA}/my/housekeeping/schedule`, { token: hkToken });
    expect(s.body.shifts).toHaveLength(1);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/schedule`, { token: hk2Token })).body.shifts).toHaveLength(0);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/schedule?start=2026-01-01&end=2026-06-01`, { token: hkToken })).status).toBe(400);
  });

  it('records the service a stayover room got, and skips inspection for it', async () => {
    const p = `/properties/${propA}/my/housekeeping/tasks`;
    const today = new Date(todayIn('America/Chicago') + 'T00:00:00.000Z');
    await prisma.room.update({ where: { id: rooms['103'] }, data: { status: 'OCCUPIED_SERVICE_REQUIRED' } });
    const so = await prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_STAYOVER', status: 'ASSIGNED', title: 'Stayover 103', roomId: rooms['103'], assignedEmployeeId: emp.hk, scheduledFor: today, estimatedMinutes: 20 } as any });

    expect((await call('PATCH', `${p}/${so.id}/start`, { token: hkToken })).status).toBe(200);
    expect((await prisma.room.findUnique({ where: { id: rooms['103'] } }))!.status).toBe('OCCUPIED_CLEANING_IN_PROGRESS');

    expect((await call('PATCH', `${p}/${so.id}/complete`, { token: hkToken, json: {} })).status).toBe(400);
    expect((await call('PATCH', `${p}/${so.id}/complete`, { token: hkToken, json: { serviceProvided: 'MINIBAR' } })).status).toBe(400);
    expect((await call('PATCH', `${p}/${so.id}/complete`, { token: hkToken, json: { serviceProvided: 'OTHER' } })).status).toBe(400);
    const ok = await call('PATCH', `${p}/${so.id}/complete`, { token: hkToken, json: { serviceProvided: 'TOWELS_ONLY', notes: 'Guest asked for extra' } });
    expect(ok.status).toBe(200);
    expect(ok.body.serviceProvided).toBe('TOWELS_ONLY');
    expect((await prisma.room.findUnique({ where: { id: rooms['103'] } }))!.status).toBe('OCCUPIED_CLEAN');

    const hist = await call('GET', `/properties/${propA}/my/housekeeping/history?days=7`, { token: hkToken });
    expect(hist.body.items.find((i: any) => i.id === so.id).serviceProvided).toBe('TOWELS_ONLY');
    const mgr = await call('GET', `/properties/${propA}/tasks`, { token: ownerA });
    expect(JSON.stringify(mgr.body)).toContain('TOWELS_ONLY');
    const trail = await prisma.taskHistory.findFirst({ where: { taskId: so.id, event: 'TASK_COMPLETED' } });
    expect(trail!.notes).toMatch(/Service: Towels only/);

    // a check-out still goes to inspection and needs no service
    expect((await prisma.room.findUnique({ where: { id: rooms['101'] } }))!.status).toBe('CLEAN_AWAITING_INSPECTION');
  });

  it('takes a problem report with a photo, and refuses anything that is not a picture', async () => {
    const p = `/properties/${propA}/my/housekeeping/issues`;
    const ok = await call('POST', p, { token: hkToken, form: photoForm({ title: 'Sink leaking', description: 'Water under the sink', priority: 'HIGH', roomId: rooms['101'], affectsRoomStatus: 'true' }) });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'OPEN', priority: 'HIGH', affectsRoomStatus: true, reportedBy: { name: 'Hana Tester' } });
    expect(ok.body.photos).toHaveLength(1);
    issueId = ok.body.id; photoId = ok.body.photos[0].id;
    expect(JSON.stringify(ok.body)).not.toMatch(/"data"/);

    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect((await call('POST', p, { token: hkToken, form: photoForm({ title: 'Bad file', description: 'xx yy', roomId: rooms['101'] }, [html], 'evil.jpg') })).status).toBe(400);
    expect((await call('POST', p, { token: hkToken, form: photoForm({ title: 'No place', description: 'xx yy' }) })).status).toBe(400);
    expect((await call('POST', p, { token: hkToken, form: photoForm({ title: 'Other org room', description: 'xx yy', roomId: 'nope' }) })).status).toBe(400);
    expect((await call('POST', p, { token: hkToken, form: photoForm({ title: 'Too many', description: 'xx yy', roomId: rooms['101'] }, Array(6).fill(JPEG)) })).status).toBe(400);
    expect((await call('POST', p, { token: hkToken, form: photoForm({ title: 'Mass', description: 'xx yy', roomId: rooms['101'], status: 'RESOLVED', assignedTechnicianId: emp.tech }) })).status).toBe(400);

    const mine = await call('GET', p, { token: hkToken });
    expect(mine.body).toHaveLength(1);
    expect((await call('GET', p, { token: hk2Token })).body).toHaveLength(0);
  });

  it('serves a photo only to people who may see that report', async () => {
    const url = `/properties/${propA}/maintenance/${issueId}/photos/${photoId}`;
    const mine = await call('GET', url, { token: hkToken });
    expect(mine.status).toBe(200);
    expect(mine.headers.get('content-type')).toBe('image/jpeg');
    expect(mine.headers.get('x-content-type-options')).toBe('nosniff');
    expect(mine.raw.equals(JPEG)).toBe(true);
    expect((await call('GET', url, { token: hk2Token })).status).toBe(403);
    expect((await call('GET', url, { token: techToken })).status).toBe(403);
    expect((await call('GET', url, { token: ownerA })).status).toBe(200);
    expect((await call('GET', url, { token: ownerB })).status).toBe(404);
    expect((await call('GET', url)).status).toBe(401);
  });

  it('lets a manager assign the report, but only to active maintenance staff', async () => {
    const m = `/properties/${propA}/maintenance`;
    const list = await call('GET', m, { token: ownerA });
    expect(list.body.find((r: any) => r.id === issueId)).toMatchObject({ status: 'OPEN', room: { number: '101' } });
    expect((await call('GET', `${m}/technicians`, { token: ownerA })).body.map((t: any) => t.firstName).sort()).toEqual(['Tess', 'Tom']);

    expect((await call('PATCH', `${m}/${issueId}`, { token: ownerA, json: { assignedTechnicianId: emp.hk } })).status).toBe(400);
    expect((await call('PATCH', `${m}/${issueId}`, { token: ownerA, json: { status: 'IN_PROGRESS' } })).status).toBe(400);
    expect((await call('PATCH', `${m}/${issueId}`, { token: ownerA, json: { companyId: 'x' } })).status).toBe(400);
    const a = await call('PATCH', `${m}/${issueId}`, { token: ownerA, json: { assignedTechnicianId: emp.tech } });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ status: 'ASSIGNED', assignedTechnician: { firstName: 'Tess' } });
    const wo = await call('POST', m, { token: ownerA, form: photoForm({ title: 'Lobby light out', description: 'Third bulb from the door', priority: 'LOW', areaId: rooms.lobby, assignedTechnicianId: emp.tech2 }, []) });
    expect(wo.status).toBe(201);
    expect(wo.body).toMatchObject({ status: 'ASSIGNED', reportedBy: { role: 'Management' }, area: { name: 'Lobby' } });
  });

  it("shows a technician only their jobs, with the reporter's photos", async () => {
    const j = await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: techToken });
    expect(j.body.map((x: any) => x.id)).toEqual([issueId]);
    expect(j.body[0]).toMatchObject({ room: { number: '101' }, reportedBy: { name: 'Hana Tester' } });
    expect(j.body[0].photos).toHaveLength(1);
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: tech2Token })).body).toHaveLength(1);
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs/${issueId}`, { token: tech2Token })).status).toBe(404);
    expect((await call('GET', `/properties/${propA}/maintenance/${issueId}/photos/${photoId}`, { token: tech2Token })).status).toBe(403);
    const pic = await call('GET', `/properties/${propA}/maintenance/${issueId}/photos/${photoId}`, { token: techToken });
    expect(pic.status).toBe(200);
    expect(pic.raw.equals(JPEG)).toBe(true);
  });

  it('walks a job through start, fix and refuses out-of-order moves', async () => {
    const p = `/properties/${propA}/my/maintenance/jobs/${issueId}`;
    expect((await call('PATCH', `${p}/start`, { token: tech2Token })).status).toBe(404);
    expect((await call('PATCH', `${p}/resolve`, { token: techToken, form: photoForm({ notes: '' }, []) })).status).toBe(400);
    expect((await call('PATCH', `${p}/start`, { token: techToken })).body.status).toBe('IN_PROGRESS');
    expect((await call('PATCH', `${p}/start`, { token: techToken })).status).toBe(400);
    expect((await call('PATCH', `${p}/resolve`, { token: techToken, form: photoForm({ notes: 'Tightened the trap fitting' }, [Buffer.from('not a picture')]) })).status).toBe(400);
    const fixed = await call('PATCH', `${p}/resolve`, { token: techToken, form: photoForm({ notes: 'Replaced the trap washer, no leak after 10 minutes' }) });
    expect(fixed.status).toBe(200);
    expect(fixed.body).toMatchObject({ status: 'RESOLVED', resolutionNotes: expect.stringContaining('washer') });
    expect(fixed.body.photos.map((x: any) => x.stage).sort()).toEqual(['REPORT', 'RESOLUTION']);
    expect((await call('PATCH', `${p}/escalate`, { token: techToken, json: { notes: 'too late' } })).status).toBe(400);

    const done = await call('GET', `/properties/${propA}/my/maintenance/jobs?scope=done`, { token: techToken });
    expect(done.body.map((x: any) => x.id)).toEqual([issueId]);
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: techToken })).body).toHaveLength(0);
    const mine = await call('GET', `/properties/${propA}/my/housekeeping/issues`, { token: hkToken });
    expect(mine.body[0]).toMatchObject({ status: 'RESOLVED', resolutionNotes: expect.stringContaining('washer') });

    const trail = await prisma.auditLog.findMany({ where: { resourceId: issueId }, orderBy: { createdAt: 'asc' } });
    expect(trail.map(t => t.action)).toEqual(['MAINTENANCE_CREATED', 'MAINTENANCE_ASSIGNED', 'MAINTENANCE_STARTED', 'MAINTENANCE_RESOLVED']);
  });

  it('lets a technician hand a job back with a reason', async () => {
    const lobby = (await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: tech2Token })).body[0];
    const p = `/properties/${propA}/my/maintenance/jobs/${lobby.id}`;
    expect((await call('PATCH', `${p}/escalate`, { token: tech2Token, json: { notes: '' } })).status).toBe(400);
    const e = await call('PATCH', `${p}/escalate`, { token: tech2Token, json: { notes: 'Needs a lift we do not have' } });
    expect(e.body.status).toBe('ESCALATED');
    expect((await call('GET', `/properties/${propA}/maintenance/${lobby.id}`, { token: ownerA })).body.activity.at(-1)).toMatchObject({ action: 'MAINTENANCE_ESCALATED', note: 'Needs a lift we do not have' });
  });

  it('lets a technician file their own work order, for themselves or for a manager to assign', async () => {
    const p = `/properties/${propA}/my/maintenance`;
    const loc = await call('GET', `${p}/locations`, { token: tech2Token });
    expect(loc.body.rooms.length).toBe(3);
    expect((await call('GET', `${p}/locations`, { token: hkToken })).status).toBe(403);

    expect((await call('POST', `${p}/jobs`, { token: tech2Token, form: photoForm({ title: 'Hallway vent rattles', description: 'Loud above room 102' }) })).status).toBe(400);
    const mine = await call('POST', `${p}/jobs`, { token: tech2Token, form: photoForm({ title: 'Loose door closer', description: 'Door to 103 slams shut', roomId: rooms['103'], priority: 'LOW' }) });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({ status: 'ASSIGNED', assignedTechnician: { firstName: 'Tom' }, reportedBy: { name: 'Tom Tester', role: 'Maintenance' } });
    expect(mine.body.photos).toHaveLength(1);

    const open = await call('POST', `${p}/jobs`, { token: tech2Token, form: photoForm({ title: 'Parking light out', description: 'Needs a lift', areaId: rooms.lobby, assignToMe: 'false' }, []) });
    expect(open.status).toBe(201);
    expect(open.body).toMatchObject({ status: 'OPEN', assignedTechnicianId: null });

    const list = await call('GET', `${p}/jobs`, { token: tech2Token });
    expect(list.body.map((j: any) => j.id).sort()).toEqual([mine.body.id, open.body.id].sort());
    const waiting = await call('GET', `${p}/jobs/${open.body.id}`, { token: tech2Token });
    expect(waiting.status).toBe(200);
    expect((await call('PATCH', `${p}/jobs/${open.body.id}/start`, { token: tech2Token })).status).toBe(404);
    expect((await call('GET', `/properties/${propA}/maintenance/${mine.body.id}/photos/${mine.body.photos[0].id}`, { token: tech2Token })).status).toBe(200);
    expect((await call('GET', `/properties/${propA}/maintenance/${mine.body.id}/photos/${mine.body.photos[0].id}`, { token: hkToken })).status).toBe(403);
    expect((await call('GET', `${p}/jobs/${mine.body.id}`, { token: techToken })).status).toBe(404);

    const mgr = await call('GET', `/properties/${propA}/maintenance?status=OPEN`, { token: ownerA });
    expect(mgr.body.find((r: any) => r.id === open.body.id).reportedBy.role).toBe('Maintenance');
    expect((await call('POST', `${p}/jobs`, { token: hkToken, form: photoForm({ title: 'x y z', description: 'x y z', roomId: rooms['103'] }) })).status).toBe(403);
  });

  it('needs the manager to approve finished work, and can send it back', async () => {
    const m = `/properties/${propA}/maintenance`;
    const summary = async () => (await call('GET', `/properties/${propA}/dashboard/summary`, { token: ownerA })).body.maintenance;

    expect((await call('GET', `${m}/${issueId}`, { token: ownerA })).body).toMatchObject({ status: 'RESOLVED', awaitingApproval: true, isActive: true });
    const before = await summary();
    expect(before.awaitingApproval).toBe(1);
    expect(before.pending).toBeGreaterThanOrEqual(1);

    for (const t of [hkToken, techToken, tech2Token]) expect((await call('POST', `${m}/${issueId}/approve`, { token: t })).status).toBe(403);
    expect((await call('POST', `${m}/${issueId}/approve`, { token: ownerB })).status).toBe(404);

    const ok = await call('POST', `${m}/${issueId}/approve`, { token: ownerA });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'CLOSED', awaitingApproval: false, isActive: false });
    expect(ok.body.approvedAt).toBeTruthy();
    expect((await call('POST', `${m}/${issueId}/approve`, { token: ownerA })).status).toBe(400);
    expect((await summary()).awaitingApproval).toBe(0);
    expect((await call('GET', `/properties/${propA}/my/housekeeping/issues`, { token: hkToken })).body[0].status).toBe('CLOSED');

    const mine = (await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: tech2Token })).body.find((j: any) => j.title === 'Loose door closer');
    const jp = `/properties/${propA}/my/maintenance/jobs/${mine.id}`;
    expect((await call('PATCH', `${jp}/start`, { token: tech2Token })).status).toBe(200);
    expect((await call('PATCH', `${jp}/resolve`, { token: tech2Token, form: photoForm({ notes: 'Adjusted the closer' }, []) })).body.status).toBe('RESOLVED');
    expect((await call('POST', `${m}/${mine.id}/send-back`, { token: ownerA, json: { notes: '' } })).status).toBe(400);
    expect((await call('POST', `${m}/${issueId}/send-back`, { token: ownerA, json: { notes: 'already closed' } })).status).toBe(400);
    const back = await call('POST', `${m}/${mine.id}/send-back`, { token: ownerA, json: { notes: 'Still slams, tighten the spring' } });
    expect(back.status).toBe(201);
    expect(back.body).toMatchObject({ status: 'ASSIGNED', resolutionNotes: null });
    const job = await call('GET', jp, { token: tech2Token });
    expect(job.body.activity.at(-1)).toMatchObject({ action: 'MAINTENANCE_SENT_BACK', note: 'Still slams, tighten the spring' });
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: tech2Token })).body.map((j: any) => j.id)).toContain(mine.id);

    await call('PATCH', `${jp}/start`, { token: tech2Token });
    await call('PATCH', `${jp}/resolve`, { token: tech2Token, form: photoForm({ notes: 'Tightened the spring, closes slowly now' }, []) });
    expect((await call('POST', `${m}/${mine.id}/approve`, { token: ownerA })).body.status).toBe('CLOSED');
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs?scope=done`, { token: tech2Token })).body.find((j: any) => j.id === mine.id).status).toBe('CLOSED');
  });

  it('shows zero on the dashboard when nothing is pending', async () => {
    const m = `/properties/${propA}/maintenance`;
    const open = (await call('GET', m, { token: ownerA })).body.filter((r: any) => r.status !== 'CLOSED');
    for (const r of open) await call('PATCH', `${m}/${r.id}`, { token: ownerA, json: { status: 'CLOSED' } });
    const s = (await call('GET', `/properties/${propA}/dashboard/summary`, { token: ownerA })).body;
    expect(s.maintenance).toEqual({ pending: 0, awaitingApproval: 0, unassigned: 0 });
  });

  it('creates a public-area cleaning task for a chosen area, and keeps ids inside the property', async () => {
    const t = `/properties/${propA}/tasks`;
    const base = { type: 'CLEANING_PUBLIC_AREA', title: 'Clean Lobby', assignedEmployeeId: emp.hk };
    expect((await call('POST', t, { token: ownerA, json: base })).status).toBe(400);
    expect((await call('POST', t, { token: ownerA, json: { ...base, areaId: 'nope' } })).status).toBe(400);
    const otherArea = await prisma.area.create({ data: { propertyId: propB, name: 'Other lobby', code: 'OL' } as any });
    expect((await call('POST', t, { token: ownerA, json: { ...base, areaId: otherArea.id } })).status).toBe(400);
    expect((await call('POST', t, { token: ownerA, json: { ...base, areaId: rooms.lobby, assignedEmployeeId: 'nope' } })).status).toBe(400);
    expect((await call('POST', t, { token: ownerA, json: { type: 'CLEANING_STAYOVER', title: 'x', roomId: 'not-a-room' } })).status).toBe(400);

    const ok = await call('POST', t, { token: ownerA, json: { ...base, areaId: rooms.lobby, description: 'Towels only, quick job', priority: 'LOW' } });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'ASSIGNED', area: { name: 'Lobby' }, assignedEmployeeId: emp.hk });
    expect(ok.body.scheduledFor).toBeTruthy();

    const day = await call('GET', `/properties/${propA}/my/housekeeping/day`, { token: hkToken });
    expect(day.body.tasks.find((x: any) => x.id === ok.body.id)).toMatchObject({ area: { name: 'Lobby' }, room: null, description: 'Towels only, quick job', priority: 'LOW' });
    const p = `/properties/${propA}/my/housekeeping/tasks/${ok.body.id}`;
    expect((await call('PATCH', `${p}/start`, { token: hkToken })).status).toBe(200);
    expect((await call('PATCH', `${p}/complete`, { token: hkToken, json: {} })).status).toBe(200);
    const dash = (await call('GET', `/properties/${propA}/dashboard/summary`, { token: ownerA })).body;
    expect(dash.areas.find((a: any) => a.name === 'Lobby')).toMatchObject({ state: 'done', tasksToday: 1, doneToday: 1 });
    expect(dash.areas.find((a: any) => a.name === 'Lobby').lastCleanedAt).toBeTruthy();
    expect((await call('GET', `/properties/${propA}/my/housekeeping/history?days=7`, { token: hkToken })).body.items.some((i: any) => i.id === ok.body.id && i.area?.name === 'Lobby')).toBe(true);
  });

  it('combines the same job asked for twice, and cleans up duplicates that already exist', async () => {
    const t = `/properties/${propA}/tasks`;
    const job = { type: 'CLEANING_STAYOVER', title: 'Stayover 102', roomId: rooms['102'] };
    const first = await call('POST', t, { token: ownerA, json: { ...job, description: 'towels', priority: 'LOW' } });
    expect(first.status).toBe(201);
    expect(first.body.merged).toBeUndefined();
    const again = await call('POST', t, { token: ownerA, json: { ...job, description: 'Towels', priority: 'HIGH' } });
    expect(again.body).toMatchObject({ id: first.body.id, merged: true, priority: 'HIGH', description: 'towels' });
    const more = await call('POST', t, { token: ownerA, json: { ...job, description: 'extra pillow' } });
    expect(more.body).toMatchObject({ id: first.body.id, merged: true, description: 'towels\nextra pillow', priority: 'HIGH' });
    expect(await prisma.task.count({ where: { propertyId: propA, roomId: rooms['102'], type: 'CLEANING_STAYOVER', status: { not: 'CANCELLED' } } })).toBe(1);
    expect((await prisma.taskHistory.count({ where: { taskId: first.body.id, event: 'TASK_MERGED' } }))).toBe(2);

    expect((await call('POST', t, { token: ownerA, json: { type: 'CLEANING_DEEP', title: 'Deep clean 102', roomId: rooms['102'] } })).body.merged).toBeUndefined();

    const today = new Date(todayIn('America/Chicago') + 'T00:00:00.000Z');
    const mk = (description: string, createdAt: Date) => prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_STAYOVER', status: 'ASSIGNED', title: 'dup', roomId: rooms['103'], scheduledFor: today, description, createdAt } as any });
    const d1 = await mk('light touch-up', new Date(Date.now() - 5000)); const d2 = await mk('Light touch-up', new Date());
    const seen = await call('GET', `${t}/duplicates`, { token: ownerA });
    expect(seen.body.extraTasks).toBeGreaterThanOrEqual(1);
    expect(seen.body.groups.some((g: any) => g.place === 'Room 103')).toBe(true);
    expect((await call('GET', `${t}/duplicates`, { token: hkToken })).status).toBe(403);
    expect((await call('POST', `${t}/merge-duplicates`, { token: techToken })).status).toBe(403);
    const done = await call('POST', `${t}/merge-duplicates`, { token: ownerA });
    expect(done.body.mergedTasks).toBeGreaterThanOrEqual(1);
    const left = await prisma.task.findMany({ where: { id: { in: [d1.id, d2.id] } } });
    expect(left.filter(x => x.status !== 'CANCELLED')).toHaveLength(1);
    expect(left.find(x => x.status === 'CANCELLED')).toBeTruthy();
    expect(await prisma.taskHistory.count({ where: { taskId: { in: [d1.id, d2.id] }, event: 'TASK_MERGED' } })).toBeGreaterThanOrEqual(2);
    expect((await call('GET', `${t}/duplicates`, { token: ownerA })).body.groups.some((g: any) => g.place === 'Room 103')).toBe(false);
    expect((await call('GET', `/properties/${propA}/tasks/duplicates`, { token: ownerB })).status).toBe(404);
  });

  describe('time off, schedule copying, staffing and the activity log', () => {
    const NEXT = () => addDays(todayIn('America/Chicago'), 3);
    let leaveId: string;
    const L = () => `/properties/${propA}/leave`;
    const mine = () => `/properties/${propA}/my/leave`;

    it('lets staff ask for time off, with sensible checks', async () => {
      const d = NEXT();
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: addDays(todayIn('America/Chicago'), -2), reason: 'Appointment' } })).status).toBe(400);
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: d, endDate: addDays(d, -1), reason: 'Appointment' } })).status).toBe(400);
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: d, reason: 'x' } })).status).toBe(400);
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: d, allDay: false, startTime: '15:00', endTime: '13:00', reason: 'Appointment' } })).status).toBe(400);
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: d, reason: 'Appointment', employeeId: emp.hk2 } })).status).toBe(400);
      const ok = await call('POST', mine(), { token: hkToken, json: { startDate: d, reason: 'Family event' } });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'PENDING', startDate: d, endDate: d, allDay: true, days: 1 });
      leaveId = ok.body.id;
      expect((await call('POST', mine(), { token: hkToken, json: { startDate: d, reason: 'Again' } })).status).toBe(409);
      const am = await call('POST', mine(), { token: hk2Token, json: { startDate: d, allDay: false, startTime: '08:00', endTime: '10:00', reason: 'Dentist' } });
      const pm = await call('POST', mine(), { token: hk2Token, json: { startDate: d, allDay: false, startTime: '13:00', endTime: '15:00', reason: 'School pickup' } });
      expect([am.status, pm.status]).toEqual([201, 201]);
      expect((await call('GET', mine(), { token: hkToken })).body.map((x: any) => x.id)).toEqual([leaveId]);
      expect((await call('POST', `${mine()}/${am.body.id}/cancel`, { token: hkToken })).status).toBe(404);
      expect((await call('POST', `${mine()}/${am.body.id}/cancel`, { token: hk2Token })).body.status).toBe('CANCELLED');
    });

    it('keeps staff out of the manager side of time off, and other hotels out of it', async () => {
      expect((await call('GET', L(), { token: hkToken })).status).toBe(403);
      expect((await call('POST', `${L()}/${leaveId}/decision`, { token: hkToken, json: { decision: 'APPROVED' } })).status).toBe(403);
      expect((await call('GET', `${mine()}`, { token: ownerA })).status).toBe(403);
      expect((await call('GET', `/properties/${propA}/leave`, { token: ownerB })).status).toBe(404);
      expect((await call('POST', `/properties/${propA}/leave/${leaveId}/decision`, { token: ownerB, json: { decision: 'APPROVED' } })).status).toBe(404);
    });

    it('shows managers the waiting requests; denying needs a reason', async () => {
      const list = await call('GET', `${L()}?status=PENDING`, { token: ownerA });
      expect(list.body.pending).toBeGreaterThanOrEqual(1);
      expect(list.body.items.find((x: any) => x.id === leaveId)).toMatchObject({ reason: 'Family event', employee: { firstName: 'Hana' } });
      expect((await call('POST', `${L()}/${leaveId}/decision`, { token: ownerA, json: { decision: 'DENIED' } })).status).toBe(400);
      expect((await call('POST', `${L()}/${leaveId}/decision`, { token: ownerA, json: { decision: 'MAYBE' } })).status).toBe(400);
    });

    it('approving takes the shift off the schedule and frees rooms not yet started; revoking puts the shift back', async () => {
      const d = NEXT();
      const date = new Date(d + 'T00:00:00.000Z');
      const shift = await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk, date, shiftStart: new Date(date.getTime() + 14 * 3600e3), shiftEnd: new Date(date.getTime() + 22 * 3600e3), status: 'SCHEDULED' } as any });
      const task = await prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_CHECKOUT', status: 'ASSIGNED', title: 'future', roomId: rooms['101'], assignedEmployeeId: emp.hk, scheduledFor: date } as any });
      const approved = await call('POST', `${L()}/${leaveId}/decision`, { token: ownerA, json: { decision: 'APPROVED', note: 'Enjoy' } });
      expect(approved.status).toBe(201);
      expect(approved.body).toMatchObject({ status: 'APPROVED', decisionNote: 'Enjoy', roomsFreed: 1, scheduleShiftsRemoved: 1 });
      expect(approved.body.decidedBy).toBeTruthy();
      expect((await prisma.schedule.findUnique({ where: { id: shift.id } }))!.status).toBe('CANCELLED');
      expect(await prisma.task.findUnique({ where: { id: task.id } })).toMatchObject({ status: 'PENDING', assignedEmployeeId: null });
      expect((await call('POST', `${L()}/${leaveId}/decision`, { token: ownerA, json: { decision: 'DENIED', note: 'changed my mind' } })).status).toBe(409);
      const blocked = await call('POST', `/properties/${propA}/schedules/employee/${emp.hk}`, { token: ownerA, json: { date: d, shiftStart: new Date(date.getTime() + 14 * 3600e3).toISOString(), shiftEnd: new Date(date.getTime() + 22 * 3600e3).toISOString() } });
      expect(blocked.status).toBe(409);
      expect(blocked.body.message).toMatch(/approved time off/);
      // staff cannot withdraw an approved request themselves
      expect((await call('POST', `${mine()}/${leaveId}/cancel`, { token: hkToken })).status).toBe(409);
      const revoked = await call('POST', `${L()}/${leaveId}/revoke`, { token: ownerA, json: { note: 'Plans changed' } });
      expect(revoked.body.status).toBe('CANCELLED');
      expect((await prisma.schedule.findUnique({ where: { id: shift.id } }))!.status).toBe('SCHEDULED');
      expect((await call('POST', `${L()}/${leaveId}/revoke`, { token: ownerA, json: {} })).status).toBe(409);
      await prisma.task.delete({ where: { id: task.id } });
      await prisma.schedule.delete({ where: { id: shift.id } });
    });

    it('lets a manager record a sick day, approved on the spot, and lets staff withdraw a waiting request', async () => {
      const today = todayIn('America/Chicago');
      const sick = await call('POST', L(), { token: ownerA, json: { employeeId: emp.tech2, startDate: today, reason: 'Called in sick' } });
      expect(sick.body).toMatchObject({ status: 'APPROVED', startDate: today });
      expect((await call('POST', L(), { token: ownerA, json: { employeeId: 'nope', startDate: today, reason: 'Called in sick' } })).status).toBe(404);
      const d = addDays(NEXT(), 20);
      const wd = await call('POST', mine(), { token: techToken, json: { startDate: d, reason: 'Vacation' } });
      expect((await call('POST', `${mine()}/${wd.body.id}/cancel`, { token: techToken })).body.status).toBe('CANCELLED');
      expect((await call('POST', `${mine()}/${wd.body.id}/cancel`, { token: techToken })).status).toBe(409);
    });

    it('checks a time-off request against the guest list and past weeks before saying staffing is fine', async () => {
      const day = addDays(NEXT(), 30);
      const date = new Date(day + 'T00:00:00.000Z');
      const shift = await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk2, date, shiftStart: new Date(date.getTime() + 14 * 3600e3), shiftEnd: new Date(date.getTime() + 22 * 3600e3), status: 'SCHEDULED' } as any });
      const req = await call('POST', mine(), { token: hk2Token, json: { startDate: day, reason: 'Wedding' } });
      expect(req.status).toBe(201);
      const url = `${L()}/${req.body.id}/impact`;

      // nothing uploaded for that day: it must say it cannot confirm, never "fine"
      const blind = await call('GET', url, { token: ownerA });
      expect(blind.status).toBe(200);
      expect(blind.body.verdict).toBe('caution');
      expect(blind.body.days).toHaveLength(1);
      expect(blind.body.days[0].date).toBe(day);
      expect(['unverified', 'tight', 'covered', 'short']).toContain(blind.body.days[0].status);
      expect(blind.body.days[0].basis).not.toBe('guest list'); // there is no guest list for that day, and it must not claim one

      // a guest list for that day: one check-out, plus an arrival so the list is known to reach the day
      const mkRes = (roomId: string, checkIn: string, checkOut: string) => prisma.reservation.create({ data: { propertyId: propA, roomId, guestName: 'Test Guest', status: 'CONFIRMED', checkIn: new Date(checkIn + 'T00:00:00Z'), checkOut: new Date(checkOut + 'T00:00:00Z'), guestCount: 1 } as any });
      const r1 = await mkRes(rooms['101'], addDays(day, -2), day);
      const r2 = await mkRes(rooms['103'], day, addDays(day, 1));
      try {
        const seen = await call('GET', url, { token: ownerA });
        expect(seen.body.verdict).toBe('risk'); // they are the only one scheduled, so nobody is left to clean the check-out
        expect(seen.body.days[0]).toMatchObject({ status: 'short', basis: 'guest list', checkouts: 1, housekeepersAfter: 0 });
        expect(seen.body.days[0].roomsAtRisk).toBeGreaterThanOrEqual(1);
        expect(seen.body.summary).toMatch(/uncleaned/);
        expect(seen.body.sources.reservationsThrough).toBe(day);
        const s2 = await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk, date, shiftStart: new Date(date.getTime() + 14 * 3600e3), shiftEnd: new Date(date.getTime() + 22 * 3600e3), status: 'SCHEDULED' } as any });
        const ok = await call('GET', url, { token: ownerA });
        expect(ok.body.days[0].status).toMatch(/covered|tight/);
        expect(ok.body.verdict).not.toBe('risk');
        await prisma.schedule.delete({ where: { id: s2.id } });
      } finally {
        await prisma.reservation.deleteMany({ where: { id: { in: [r1.id, r2.id] } } });
      }

      expect((await call('GET', url, { token: hk2Token })).status).toBe(403);
      expect((await call('GET', url, { token: ownerB })).status).toBe(404);
      expect((await call('GET', `${L()}/nope/impact`, { token: ownerA })).status).toBe(404);
      const tech = await call('POST', mine(), { token: techToken, json: { startDate: addDays(day, 1), reason: 'Vacation' } });
      expect((await call('GET', `${L()}/${tech.body.id}/impact`, { token: ownerA })).body.verdict).toBe('no_effect');
      await call('POST', `${mine()}/${tech.body.id}/cancel`, { token: techToken });
      await call('POST', `${mine()}/${req.body.id}/cancel`, { token: hk2Token });
      await prisma.schedule.delete({ where: { id: shift.id } });
    });

    it('tells managers what is waiting, what is new to them and what is overdue, and keeps it to managers', async () => {
      const N = `/properties/${propA}/notifications`;
      const day = addDays(NEXT(), 40);
      const req = await call('POST', mine(), { token: hk2Token, json: { startDate: day, reason: 'Trip' } });
      const old = await prisma.maintenanceReport.create({ data: { propertyId: propA, roomId: rooms['101'], title: 'Water leak', description: 'Ceiling', priority: 'URGENT', status: 'OPEN', createdAt: new Date(Date.now() - 2 * 3600e3) } });
      const fresh = await prisma.maintenanceReport.create({ data: { propertyId: propA, roomId: rooms['102'], title: 'Loose handle', description: 'Door', priority: 'LOW', status: 'OPEN' } });
      const done = await prisma.maintenanceReport.create({ data: { propertyId: propA, roomId: rooms['103'], title: 'Fixed TV', description: 'x', priority: 'NORMAL', status: 'RESOLVED', resolvedAt: new Date() } });
      try {
        const a = await call('GET', N, { token: ownerA });
        expect(a.status).toBe(200);
        const byKey = (k: string) => a.body.items.find((i: any) => i.key === k);
        expect(byKey(`leave:${req.body.id}`)).toMatchObject({ section: 'time-off', seen: false, overdue: false, link: '/time-off' });
        expect(byKey(`leave:${req.body.id}`).title).toMatch(/Hana|Hugo/);
        expect(byKey(`maint-open:${old.id}`)).toMatchObject({ section: 'maintenance', overdue: true, priority: 'URGENT' });
        expect(byKey(`maint-open:${old.id}`).overdueReason).toMatch(/Waiting 2 h/);
        expect(byKey(`maint-open:${fresh.id}`).overdue).toBe(false);
        expect(byKey(`maint-approval:${done.id}`)).toMatchObject({ kind: 'maint-approval', link: '/maintenance' });
        expect(a.body.items[0].overdue).toBe(true);
        expect(a.body.counts.maintenance.overdue).toBeGreaterThanOrEqual(1);
        expect(a.body.counts.timeOff.total).toBeGreaterThanOrEqual(1);
        const unseenBefore = a.body.counts.maintenance.unseen;

        // opening the page marks them as seen for this manager only
        const keys = [`maint-open:${old.id}`, `maint-open:${fresh.id}`];
        expect((await call('POST', `${N}/seen`, { token: ownerA, json: { keys } })).body).toMatchObject({ marked: 2 });
        expect((await call('POST', `${N}/seen`, { token: ownerA, json: { keys } })).body).toMatchObject({ marked: 0 });
        const b = await call('GET', N, { token: ownerA });
        expect(b.body.items.find((i: any) => i.key === keys[0]).seen).toBe(true);
        expect(b.body.counts.maintenance.unseen).toBe(unseenBefore - 2);
        expect(b.body.counts.maintenance.overdue).toBe(a.body.counts.maintenance.overdue);

        expect((await call('POST', `${N}/seen`, { token: ownerA, json: { keys: ['nope'] } })).status).toBe(400);
        expect((await call('POST', `${N}/seen`, { token: ownerA, json: { keys: Array.from({ length: 201 }, (_, i) => `leave:a${i}`) } })).status).toBe(400);
        expect((await call('POST', `${N}/seen`, { token: ownerA, json: {} })).status).toBe(400);

        await call('POST', `${L()}/${req.body.id}/decision`, { token: ownerA, json: { decision: 'DENIED', note: 'Busy that week' } });
        await prisma.maintenanceReport.update({ where: { id: fresh.id }, data: { status: 'CLOSED' } });
        const c = await call('GET', N, { token: ownerA });
        expect(c.body.items.some((i: any) => i.key === `leave:${req.body.id}` || i.key === `maint-open:${fresh.id}`)).toBe(false);

        for (const t of [hkToken, hk2Token, techToken]) { expect((await call('GET', N, { token: t })).status).toBe(403); expect((await call('POST', `${N}/seen`, { token: t, json: { keys } })).status).toBe(403); }
        expect((await call('GET', N, { token: ownerB })).status).toBe(404);
      } finally {
        await prisma.maintenanceReport.deleteMany({ where: { id: { in: [old.id, fresh.id, done.id] } } });
      }
    });

    it('keeps the hotel\'s standard shift and lunch, 9:00 to 5:30 with 30 minutes off by default', async () => {
      const R = `/properties/${propA}/schedules/rules`;
      const first = await call('GET', R, { token: ownerA });
      expect(first.body).toMatchObject({ startTime: '09:00', endTime: '17:30', lunchMinutes: 30, standardPaidMinutes: 480 });
      expect((await call('GET', `/properties/${propA}/schedules/week?start=${todayIn('America/Chicago')}`, { token: ownerA })).body.rules).toMatchObject({ standardShiftMinutes: 480, lunchMinutes: 30, startTime: '09:00', endTime: '17:30' });
      const bad = [{ startTime: '9am', endTime: '17:30', lunchMinutes: 30 }, { startTime: '09:00', endTime: '17:30', lunchMinutes: 500 }, { startTime: '09:00', endTime: '09:00', lunchMinutes: 30 }, {}];
      for (const b of bad) expect((await call('PUT', R, { token: ownerA, json: b })).status).toBe(400);
      expect((await call('PUT', R, { token: hkToken, json: bad[0] })).status).toBe(403);
      expect((await call('GET', R, { token: hkToken })).status).toBe(403);
      expect((await call('GET', R, { token: ownerB })).status).toBe(404);
      const saved = await call('PUT', R, { token: ownerA, json: { startTime: '08:00', endTime: '16:00', lunchMinutes: 0 } });
      expect(saved.body).toMatchObject({ startTime: '08:00', endTime: '16:00', lunchMinutes: 0, standardPaidMinutes: 480 });
      expect((await call('GET', R, { token: ownerA })).body.lunchMinutes).toBe(0);
      expect((await call('GET', `/properties/${propA}/activity?action=SHIFT_RULES_CHANGED`, { token: ownerA })).body.items).toHaveLength(1);
      await call('PUT', R, { token: ownerA, json: { startTime: '09:00', endTime: '17:30', lunchMinutes: 30 } });
    });

    it('shows who is working overtime: long shifts and more than 40 hours in the week', async () => {
      const today = todayIn('America/Chicago');
      const dow = new Date(today + 'T00:00:00Z').getUTCDay();
      const sunday = addDays(today, 63 - dow);
      const W = `/properties/${propA}/schedules/week`;
      const mk = (employeeId: string, offset: number, from: number, to: number, extra: any = {}) => {
        const date = new Date(addDays(sunday, offset) + 'T00:00:00.000Z');
        return prisma.schedule.create({ data: { propertyId: propA, employeeId, date, shiftStart: new Date(date.getTime() + from * 3600e3), shiftEnd: new Date(date.getTime() + to * 3600e3), status: 'SCHEDULED', ...extra } as any });
      };
      const made: string[] = [];
      try {
        for (let i = 0; i < 6; i++) made.push((await mk(emp.hk, i, 14, 22.5)).id);
        made.push((await mk(emp.hk2, 1, 14, 24.5)).id);
        made.push((await mk(emp.tech, 2, 14, 22.5)).id);
        made.push((await mk(emp.tech, 3, 14, 22.5, { status: 'CANCELLED' })).id);
        const w = await call('GET', `${W}?start=${addDays(sunday, 3)}`, { token: ownerA });
        expect(w.status).toBe(200);
        expect(w.body).toMatchObject({ weekStart: sunday, weekEnd: addDays(sunday, 6), rules: { weeklyLimitMinutes: 2400 } });
        expect(w.body.rules.standardShiftMinutes).toBeGreaterThan(0);
        expect(w.body.employees[emp.hk]).toMatchObject({ workedMinutes: 2880, weeklyOvertimeMinutes: 480, level: 'overtime' });
        expect(w.body.employees[emp.hk2]).toMatchObject({ workedMinutes: 600, longShifts: 1, level: 'overtime' });
        expect(w.body.employees[emp.tech]).toMatchObject({ workedMinutes: 480, level: 'ok' });
        const last = w.body.schedules.find((x: any) => x.id === made[5]);
        expect(last.hours).toMatchObject({ workedMinutes: 480, overtimeMinutes: 480, reason: 'weekly' });
        const long = w.body.schedules.find((x: any) => x.id === made[6]);
        expect(long.hours).toMatchObject({ workedMinutes: 600, overtimeMinutes: 600 - w.body.rules.standardShiftMinutes, reason: 'long-shift' });
        expect(w.body.schedules).toHaveLength(8);
        expect(w.body.summary.inOvertime).toBe(2);
        expect((await call('GET', `${W}?start=${addDays(sunday, 14)}`, { token: ownerA })).body.schedules).toHaveLength(0);
        expect((await call('GET', `${W}?start=nope`, { token: ownerA })).status).toBe(400);
        expect((await call('GET', `${W}?start=${sunday}`, { token: hkToken })).status).toBe(403);
        expect((await call('GET', `${W}?start=${sunday}`, { token: ownerB })).status).toBe(404);
      } finally {
        await prisma.schedule.deleteMany({ where: { id: { in: made } } });
      }
    });

    it('lets a technician see only their own schedule, with overtime marked', async () => {
      const today = todayIn('America/Chicago');
      const sunday = addDays(today, 70 - new Date(today + 'T00:00:00Z').getUTCDay());
      const mkShift = (employeeId: string, off: number, from: number, to: number) => {
        const date = new Date(addDays(sunday, off) + 'T00:00:00.000Z');
        return prisma.schedule.create({ data: { propertyId: propA, employeeId, date, shiftStart: new Date(date.getTime() + from * 3600e3), shiftEnd: new Date(date.getTime() + to * 3600e3), status: 'SCHEDULED' } as any });
      };
      const a = await mkShift(emp.tech, 1, 14, 22.5), b = await mkShift(emp.tech, 2, 14, 25), other = await mkShift(emp.tech2, 1, 14, 22.5);
      try {
        const url = `/properties/${propA}/my/maintenance/schedule?start=${sunday}`;
        const r = await call('GET', url, { token: techToken });
        expect(r.status).toBe(200);
        expect(r.body.shifts.map((x: any) => x.id).sort()).toEqual([a.id, b.id].sort());
        expect(r.body.shifts.find((x: any) => x.id === a.id).hours).toMatchObject({ workedMinutes: 480, overtimeMinutes: 0 });
        expect(r.body.shifts.find((x: any) => x.id === b.id).hours).toMatchObject({ workedMinutes: 630, overtimeMinutes: 150, reason: 'long-shift' });
        expect(r.body.weeks[sunday].workedMinutes).toBe(1110);
        expect(r.body.standardShiftMinutes).toBeGreaterThan(0);
        expect((await call('GET', url, { token: hkToken })).status).toBe(403);
        expect((await call('GET', url, { token: ownerA })).status).toBe(403);
        expect((await call('GET', `/properties/${propA}/my/housekeeping/schedule?start=${sunday}`, { token: techToken })).status).toBe(403);
        expect((await call('GET', `/properties/${propA}/my/maintenance/schedule?start=bad`, { token: techToken })).status).toBe(400);
      } finally {
        await prisma.schedule.deleteMany({ where: { id: { in: [a.id, b.id, other.id] } } });
      }
    });

    it('copies a week of shifts forward, shows a preview first, and skips days off and days already filled', async () => {
      const today = todayIn('America/Chicago');
      const s = `/properties/${propA}/schedules/copy`;
      const body = { sourceDate: today, mode: 'NEXT_WEEK', department: 'HOUSEKEEPING' };
      expect((await call('POST', s, { token: hkToken, json: body })).status).toBe(403);
      expect((await call('POST', s, { token: ownerA, json: { ...body, mode: 'FOREVER' } })).status).toBe(400);
      expect((await call('POST', s, { token: ownerB, json: body })).status).toBe(404);
      const preview = await call('POST', s, { token: ownerA, json: { ...body, dryRun: true } });
      expect(preview.body).toMatchObject({ dryRun: true, shiftsToAdd: 1, skippedBecauseOfLeave: 0 });
      expect(await prisma.schedule.count({ where: { propertyId: propA, date: { gt: new Date(today + 'T00:00:00.000Z') }, employeeId: emp.hk } })).toBeGreaterThanOrEqual(0);
      const before = await prisma.schedule.count({ where: { propertyId: propA, employeeId: emp.hk } });
      const real = await call('POST', s, { token: ownerA, json: body });
      expect(real.body).toMatchObject({ dryRun: false, shiftsToAdd: 1 });
      expect(await prisma.schedule.count({ where: { propertyId: propA, employeeId: emp.hk } })).toBe(before + 1);
      const target = addDays(today, 7);
      const copied = await prisma.schedule.findFirst({ where: { employeeId: emp.hk, date: new Date(target + 'T00:00:00.000Z') } });
      expect(copied).toBeTruthy();
      const wall = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d);
      const src = await prisma.schedule.findFirst({ where: { employeeId: emp.hk, date: new Date(today + 'T00:00:00.000Z') } });
      expect(wall(copied!.shiftStart)).toBe(wall(src!.shiftStart));
      // run again: it is already there, so nothing is added
      expect((await call('POST', s, { token: ownerA, json: body })).body).toMatchObject({ shiftsToAdd: 0, skippedBecauseAlreadyScheduled: 1 });
      await prisma.schedule.deleteMany({ where: { id: copied!.id } });
      const off = await call('POST', L(), { token: ownerA, json: { employeeId: emp.hk, startDate: target, reason: 'Vacation' } });
      expect(off.body.status).toBe('APPROVED');
      expect((await call('POST', s, { token: ownerA, json: body })).body).toMatchObject({ shiftsToAdd: 0, skippedBecauseOfLeave: 1 });
      expect((await call('POST', s, { token: ownerA, json: { ...body, mode: 'WEEKS', weeks: 3, dryRun: true } })).body.shiftsToAdd).toBeGreaterThanOrEqual(2);
      expect((await call('POST', s, { token: ownerA, json: { ...body, mode: 'MONTH', month: addDays(today, 45).slice(0, 7), dryRun: true } })).body.shiftsToAdd).toBeGreaterThanOrEqual(3);
      await prisma.schedule.deleteMany({ where: { propertyId: propA, employeeId: emp.hk, date: { gt: new Date(today + 'T00:00:00.000Z') } } });
    });

    it('suggests how many housekeepers each day needs, and why', async () => {
      const o = await call('GET', `/properties/${propA}/staffing/outlook`, { token: ownerA });
      expect(o.status).toBe(200);
      expect(o.body.days).toHaveLength(14);
      expect(o.body.days[0]).toMatchObject({ date: todayIn('America/Chicago') });
      for (const d of o.body.days) { expect(['short', 'tight', 'ok', 'over', 'unknown']).toContain(d.status); expect(d.reasons.length).toBeGreaterThan(0); }
      expect(typeof o.body.headline).toBe('string');
      expect(o.body.sources).toHaveProperty('reservationsThrough');
      expect((await call('GET', `/properties/${propA}/staffing/outlook`, { token: hkToken })).status).toBe(403);
      expect((await call('GET', `/properties/${propA}/staffing/outlook`, { token: ownerB })).status).toBe(404);
    });

    it('keeps an activity log managers can search and download, closed to staff and other hotels', async () => {
      const log = await call('GET', `/properties/${propA}/activity`, { token: ownerA });
      expect(log.status).toBe(200);
      const actions = log.body.items.map((i: any) => i.action);
      for (const a of ['LEAVE_REQUESTED', 'LEAVE_APPROVED', 'LEAVE_REVOKED', 'SCHEDULE_COPIED', 'TASK_MERGED']) expect(actions).toContain(a);
      const approved = log.body.items.find((i: any) => i.action === 'LEAVE_APPROVED');
      expect(approved).toMatchObject({ label: 'Time off approved', who: expect.any(String) });
      expect(approved.summary).toMatch(/Hana Tester/);
      expect(JSON.stringify(log.body)).not.toMatch(/passwordHash|temporaryPassword/);
      const filtered = await call('GET', `/properties/${propA}/activity?action=SCHEDULE_COPIED`, { token: ownerA });
      expect(filtered.body.items.every((i: any) => i.action === 'SCHEDULE_COPIED')).toBe(true);
      expect(log.body.filters.actions.length).toBeGreaterThan(3);
      for (const t of [hkToken, techToken]) expect((await call('GET', `/properties/${propA}/activity`, { token: t })).status).toBe(403);
      expect((await call('GET', `/properties/${propA}/activity`, { token: ownerB })).status).toBe(404);
      expect((await call('GET', `/properties/${propA}/activity`, { token: ownerA })).body.items.some((i: any) => i.resourceId && i.details === undefined)).toBe(false);

      const today = todayIn('America/Chicago');
      expect((await call('GET', `/properties/${propA}/activity/export`, { token: ownerA })).status).toBe(400);
      const csv = await call('GET', `/properties/${propA}/activity/export?from=${addDays(today, -1)}&to=${addDays(today, 1)}`, { token: ownerA });
      expect(csv.status).toBe(200);
      expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
      expect(csv.headers.get('content-disposition')).toMatch(/attachment/);
      expect(csv.raw.toString()).toMatch(/When \(hotel time\),Who,Role/);
      expect(csv.raw.toString()).toMatch(/Time off approved/);
      const work = await call('GET', `/properties/${propA}/records/work?from=${addDays(today, -1)}&to=${addDays(today, 1)}`, { token: ownerA });
      expect(work.body.total).toBeGreaterThan(0);
      expect(work.body.items[0]).toHaveProperty('place');
      const workCsv = await call('GET', `/properties/${propA}/records/work/export?from=${today}&to=${today}`, { token: ownerA });
      expect(workCsv.raw.toString()).toMatch(/Date,Room or area,Job type/);
      expect((await call('GET', `/properties/${propA}/records/work?from=2026-13-01&to=2026-12-01`, { token: ownerA })).status).toBe(400);
      const leaveCsv = await call('GET', `/properties/${propA}/records/leave/export?from=${today}&to=${addDays(today, 60)}`, { token: ownerA });
      expect(leaveCsv.raw.toString()).toMatch(/Employee,Department,From,To/);
      expect(leaveCsv.raw.toString()).toMatch(/Hana Tester/);
      expect((await call('GET', `/properties/${propA}/records/work/export?from=${today}&to=${today}`, { token: hkToken })).status).toBe(403);
    });
  });

  it('adds, edits and deletes public areas with checks', async () => {
    const a = `/properties/${propA}/areas`;
    expect((await call('POST', a, { token: ownerA, json: { name: 'x', category: 'LOBBY' } })).status).toBe(400);
    expect((await call('POST', a, { token: ownerA, json: { name: 'Pool Deck', category: 'SPA' } })).status).toBe(400);
    expect((await call('POST', a, { token: ownerA, json: { name: 'Pool Deck', category: 'POOL_AREA', propertyId: propB } })).status).toBe(400);
    expect((await call('POST', a, { token: ownerA, json: { name: 'Pool Deck', category: 'POOL_AREA', estimatedMinutes: 0 } })).status).toBe(400);

    const ok = await call('POST', a, { token: ownerA, json: { name: 'Pool Deck', category: 'POOL_AREA', estimatedMinutes: 25, cleaningFrequencyMinutes: 240 } });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ name: 'Pool Deck', code: 'POOL-DECK', category: 'POOL_AREA', estimatedMinutes: 25, cleaningFrequencyMinutes: 240, propertyId: propA });
    expect((await call('POST', a, { token: ownerA, json: { name: 'pool deck', category: 'OTHER' } })).status).toBe(409);
    expect((await call('GET', a, { token: ownerA })).body.map((x: any) => x.name)).toContain('Pool Deck');
    expect((await call('GET', `/properties/${propB}/areas`, { token: ownerA })).status).toBe(404);
    for (const t of [hkToken, techToken]) expect((await call('POST', a, { token: t, json: { name: 'Nope', category: 'OTHER' } })).status).toBe(403);

    const up = await call('PATCH', `${a}/${ok.body.id}`, { token: ownerA, json: { name: 'Pool Terrace', estimatedMinutes: 30, cleaningFrequencyMinutes: null } });
    expect(up.body).toMatchObject({ name: 'Pool Terrace', estimatedMinutes: 30, cleaningFrequencyMinutes: null, code: 'POOL-DECK' });
    expect((await call('PATCH', `${a}/${ok.body.id}`, { token: ownerA, json: { code: 'HACK' } })).status).toBe(400);
    expect((await call('PATCH', `${a}/${ok.body.id}`, { token: ownerB, json: { name: 'Stolen' } })).status).toBe(404);

    // an area with history cannot be deleted; a fresh one can
    expect((await call('DELETE', `${a}/${rooms.lobby}`, { token: ownerA })).status).toBe(409);
    expect((await call('DELETE', `${a}/${ok.body.id}`, { token: ownerA })).status).toBe(200);
    expect((await call('GET', `${a}/${ok.body.id}`, { token: ownerA })).status).toBe(404);
  });

  it('sets how often public areas are cleaned each week, and says which are due and when', async () => {
    const A = `/properties/${propA}/areas`;
    const today = todayIn('America/Chicago');
    for (const bad of [0, 22, 2.5, 'weekly']) expect((await call('POST', A, { token: ownerA, json: { name: 'Bad ' + bad, category: 'LOBBY', timesPerWeek: bad } })).status).toBe(400);
    const gym = await call('POST', A, { token: ownerA, json: { name: 'Fitness Room', category: 'FITNESS_CENTER', estimatedMinutes: 20, timesPerWeek: 1 } });
    expect(gym.status).toBe(201);
    expect(gym.body.timesPerWeek).toBe(1);
    const lounge = await call('POST', A, { token: ownerA, json: { name: 'Guest Lounge', category: 'OTHER', estimatedMinutes: 15, timesPerWeek: 1 } });
    const flex = await call('POST', A, { token: ownerA, json: { name: 'Back Hall', category: 'HALLWAY' } });
    expect(flex.body.timesPerWeek).toBeNull();
    const shiftDays = [today, addDays(today, 1), addDays(today, 2)];
    const madeShifts: string[] = [];
    const made: string[] = [];
    try {
      for (const d of shiftDays) {
        if (!(await prisma.schedule.findFirst({ where: { employeeId: emp.hk, date: new Date(d + 'T00:00:00Z') } }))) {
          madeShifts.push((await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk, date: new Date(d + 'T00:00:00Z'), shiftStart: new Date(d + 'T15:00:00Z'), shiftEnd: new Date(d + 'T23:30:00Z'), status: 'SCHEDULED' } as any })).id);
        }
      }
      const due = await call('GET', `${A}/cleaning-due`, { token: ownerA });
      expect(due.status).toBe(200);
      const by = (name: string) => due.body.areas.find((x: any) => x.name === name);
      expect(by('Fitness Room')).toMatchObject({ state: 'due', timesPerWeek: 1, doneThisWeek: 0 });
      expect(by('Fitness Room').suggestion.date >= today).toBe(true);
      expect(by('Back Hall').state).toBe('as_needed');
      expect(due.body.summary.due + due.body.summary.overdue).toBeGreaterThanOrEqual(2);
      expect(due.body.areas.map((x: any) => x.state).slice(0, 2).every((st: string) => st === 'due' || st === 'overdue')).toBe(true);

      made.push((await prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_PUBLIC_AREA', status: 'COMPLETED', title: 'Fitness', areaId: gym.body.id, scheduledFor: new Date(today + 'T00:00:00Z'), completedAt: new Date(), estimatedMinutes: 20 } as any })).id);
      made.push((await prisma.task.create({ data: { propertyId: propA, type: 'CLEANING_PUBLIC_AREA', status: 'PENDING', title: 'Lounge', areaId: lounge.body.id, scheduledFor: new Date(addDays(today, 1) + 'T00:00:00Z'), estimatedMinutes: 15 } as any })).id);
      const again = await call('GET', `${A}/cleaning-due`, { token: ownerA });
      expect(again.body.areas.find((x: any) => x.name === 'Fitness Room')).toMatchObject({ state: 'done_week', doneThisWeek: 1, suggestion: null });
      expect(again.body.areas.find((x: any) => x.name === 'Guest Lounge').state).toBe('scheduled');

      for (const t of [hkToken, techToken]) expect((await call('GET', `${A}/cleaning-due`, { token: t })).status).toBe(403);
      expect((await call('GET', `/properties/${propB}/areas/cleaning-due`, { token: ownerA })).status).toBe(404);
      const cleared = await call('PATCH', `${A}/${gym.body.id}`, { token: ownerA, json: { timesPerWeek: null } });
      expect(cleared.body.timesPerWeek).toBeNull();
      expect((await call('PATCH', `${A}/${gym.body.id}`, { token: ownerA, json: { timesPerWeek: 30 } })).status).toBe(400);
    } finally {
      await prisma.task.deleteMany({ where: { id: { in: made } } });
      await prisma.schedule.deleteMany({ where: { id: { in: madeShifts } } });
      for (const id of [gym.body.id, lounge.body.id, flex.body.id]) await prisma.area.delete({ where: { id } }).catch(() => undefined);
    }
  });

  it('moves old shifts to the standard hours only when asked, after a preview, and never touches the past', async () => {
    const today = todayIn('America/Chicago');
    const day = addDays(today, 100);
    const S = `/properties/${propA}/schedules/standard-hours`;
    const shift = await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk, date: new Date(day + 'T00:00:00Z'), shiftStart: zonedToUtc(day, '08:00', 'America/Chicago'), shiftEnd: zonedToUtc(day, '16:00', 'America/Chicago'), status: 'SCHEDULED' } as any });
    const standard = await prisma.schedule.create({ data: { propertyId: propA, employeeId: emp.hk2, date: new Date(day + 'T00:00:00Z'), shiftStart: zonedToUtc(day, '09:00', 'America/Chicago'), shiftEnd: zonedToUtc(day, '17:30', 'America/Chicago'), status: 'SCHEDULED' } as any });
    try {
      const preview = await call('POST', S, { token: ownerA, json: { from: day, to: day, dryRun: true } });
      expect(preview.status).toBe(201);
      expect(preview.body).toMatchObject({ dryRun: true, standardStart: '09:00', standardEnd: '17:30', alreadyStandard: 1 });
      expect(preview.body.shifts.map((x: any) => x.id)).toEqual([shift.id]);
      expect((await prisma.schedule.findUnique({ where: { id: shift.id } }))!.shiftStart.getTime()).toBe(zonedToUtc(day, '08:00', 'America/Chicago').getTime());

      expect((await call('POST', S, { token: ownerA, json: { from: addDays(today, -3), to: today, dryRun: true } })).status).toBe(400);
      expect((await call('POST', S, { token: ownerA, json: { from: day, to: addDays(day, 400), dryRun: true } })).status).toBe(400);
      expect((await call('POST', S, { token: ownerA, json: { from: day, to: day } })).status).toBe(400);
      expect((await call('POST', S, { token: ownerA, json: { from: day, to: day, ids: [standard.id] } })).status).toBe(400);
      for (const t of [hkToken, techToken]) expect((await call('POST', S, { token: t, json: { from: day, to: day, dryRun: true } })).status).toBe(403);
      expect((await call('POST', `/properties/${propB}/schedules/standard-hours`, { token: ownerA, json: { dryRun: true } })).status).toBe(404);

      const done = await call('POST', S, { token: ownerA, json: { from: day, to: day, ids: [shift.id] } });
      expect(done.body).toMatchObject({ dryRun: false, changed: 1 });
      const after = await prisma.schedule.findUnique({ where: { id: shift.id } });
      expect(after!.shiftStart.getTime()).toBe(zonedToUtc(day, '09:00', 'America/Chicago').getTime());
      expect(after!.shiftEnd.getTime()).toBe(zonedToUtc(day, '17:30', 'America/Chicago').getTime());
      expect((await call('POST', S, { token: ownerA, json: { from: day, to: day, dryRun: true } })).body.shifts).toHaveLength(0);
      expect((await call('GET', `/properties/${propA}/activity?action=SHIFTS_SET_TO_STANDARD`, { token: ownerA })).body.items).toHaveLength(1);
    } finally {
      await prisma.schedule.deleteMany({ where: { id: { in: [shift.id, standard.id] } } });
    }
  });

  it('takes rooms out of order for a number of days with a reason, and brings them back', async () => {
    const R = (id: string) => `/properties/${propA}/rooms/${id}/out-of-order`;
    const today = todayIn('America/Chicago');
    const room = await prisma.room.create({ data: { propertyId: propA, number: 'OOO1', status: 'CLEAN_VACANT' } as any });
    const guestRoom = await prisma.room.create({ data: { propertyId: propA, number: 'OOO2', status: 'OCCUPIED_CLEAN' } as any });
    const made: string[] = [];
    try {
      expect((await call('POST', R(room.id), { token: ownerA, json: { reason: 'Water leak' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 3, returnDate: addDays(today, 3), reason: 'Water leak' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 0, reason: 'Water leak' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 366, reason: 'Water leak' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 3 } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 3, reason: 'ab' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { returnDate: today, reason: 'Water leak' } })).status).toBe(400);
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 3, reason: 'Water leak', status: 'X' } })).status).toBe(400);
      for (const t of [hkToken, techToken]) expect((await call('POST', R(room.id), { token: t, json: { days: 3, reason: 'Water leak' } })).status).toBe(403);
      expect((await call('POST', R(room.id), { token: ownerB, json: { days: 3, reason: 'Water leak' } })).status).toBe(404);
      expect((await call('POST', R(guestRoom.id), { token: ownerA, json: { days: 3, reason: 'Repainting' } })).status).toBe(409);
      expect((await call('PATCH', `/properties/${propA}/rooms/${room.id}/status`, { token: ownerA, json: { status: 'OUT_OF_ORDER' } })).status).toBe(400);

      made.push((await prisma.reservation.create({ data: { propertyId: propA, roomId: room.id, status: 'CONFIRMED', checkIn: new Date(addDays(today, 2) + 'T00:00:00Z'), checkOut: new Date(addDays(today, 4) + 'T00:00:00Z'), confirmationNumber: 'OOO-RES', guestName: 'Test Guest' } as any })).id);
      const warn = await call('POST', R(room.id), { token: ownerA, json: { days: 5, reason: 'Water leak in bathroom' } });
      expect(warn.status).toBe(409);
      expect(warn.body.code).toBe('RESERVATIONS_OVERLAP');
      expect(warn.body.conflicts).toEqual([{ arrives: addDays(today, 2), departs: addDays(today, 4) }]);
      expect(JSON.stringify(warn.body)).not.toMatch(/Test Guest/);
      expect((await prisma.room.findUnique({ where: { id: room.id } }))!.status).toBe('CLEAN_VACANT');

      const task = await prisma.task.create({ data: { propertyId: propA, roomId: room.id, type: 'CLEANING_CHECKOUT', status: 'PENDING', title: 'Clean OOO1', scheduledFor: new Date(today + 'T00:00:00Z') } as any });
      made.push(task.id);
      const ok = await call('POST', R(room.id), { token: ownerA, json: { days: 5, reason: '  Water leak   in bathroom ', acknowledgeReservations: true } });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ startDate: today, endDate: addDays(today, 5), days: 5, reason: 'Water leak in bathroom', cancelledTasks: 1, reservationsInPeriod: 1 });
      expect(await prisma.room.findUnique({ where: { id: room.id } })).toMatchObject({ status: 'OUT_OF_ORDER', isOutOfOrder: true });
      expect((await prisma.task.findUnique({ where: { id: task.id } }))!.status).toBe('CANCELLED');
      expect((await call('POST', R(room.id), { token: ownerA, json: { days: 2, reason: 'Again' } })).status).toBe(409);
      expect((await call('PATCH', `/properties/${propA}/rooms/${room.id}/status`, { token: ownerA, json: { status: 'DIRTY_VACANT' } })).status).toBe(400);
      expect((await call('POST', `/properties/${propA}/rooms/bulk-status`, { token: ownerA, json: { roomIds: [room.id], status: 'DIRTY_VACANT' } })).status).not.toBe(201);

      const list = await call('GET', `/properties/${propA}/rooms/out-of-order`, { token: ownerA });
      expect(list.body.find((x: any) => x.number === 'OOO1')).toMatchObject({ days: 5, daysLeft: 5, reason: 'Water leak in bathroom', endDate: addDays(today, 5) });
      expect((await call('GET', `/properties/${propA}/rooms/out-of-order`, { token: hkToken })).status).toBe(403);
      expect((await call('GET', `/properties/${propA}/rooms`, { token: ownerA })).body.find((x: any) => x.number === 'OOO1').outOfOrderPeriods[0].reason).toBe('Water leak in bathroom');
      expect((await call('GET', `/properties/${propA}/dashboard/floor-view`, { token: ownerA })).status).toBe(200);

      await call('POST', `/properties/${propA}/tasks/generate-daily?autoAssign=false&date=${today}`, { token: ownerA });
      expect(await prisma.room.findUnique({ where: { id: room.id } })).toMatchObject({ status: 'OUT_OF_ORDER', isOutOfOrder: true });
      expect(await prisma.task.count({ where: { roomId: room.id, status: { in: ['PENDING', 'ASSIGNED'] } } })).toBe(0);

      expect((await call('PATCH', R(room.id), { token: ownerA, json: {} })).status).toBe(400);
      expect((await call('PATCH', R(room.id), { token: ownerA, json: { returnDate: today } })).status).toBe(400);
      const ext = await call('PATCH', R(room.id), { token: ownerA, json: { days: 8, reason: 'Water leak and mold' } });
      expect(ext.body).toMatchObject({ endDate: addDays(today, 8), reason: 'Water leak and mold' });

      // bring it back early: dirty vacant, so it gets cleaned before it is sold
      const back = await call('POST', `${R(room.id)}/return`, { token: ownerA });
      expect(back.body.status).toBe('DIRTY_VACANT');
      expect(await prisma.room.findUnique({ where: { id: room.id } })).toMatchObject({ status: 'DIRTY_VACANT', isOutOfOrder: false });
      expect((await call('POST', `${R(room.id)}/return`, { token: ownerA })).status).toBe(404);
      const hist = await call('GET', R(room.id), { token: ownerA });
      expect(hist.body.current).toBeNull();
      expect(hist.body.past[0]).toMatchObject({ reason: 'Water leak and mold', endedBy: 'MANUAL', days: 8 });
      expect(hist.body.past[0].returnedBy).toEqual(expect.any(String));

      const old = await prisma.roomOutOfOrder.create({ data: { propertyId: propA, roomId: room.id, startDate: new Date(addDays(today, -5) + 'T00:00:00Z'), endDate: new Date(today + 'T00:00:00Z'), reason: 'Carpet replacement' } });
      await prisma.room.update({ where: { id: room.id }, data: { status: 'OUT_OF_ORDER', isOutOfOrder: true } });
      expect((await call('GET', `/properties/${propA}/rooms/out-of-order`, { token: ownerA })).body.find((x: any) => x.number === 'OOO1')).toBeUndefined();
      expect(await prisma.room.findUnique({ where: { id: room.id } })).toMatchObject({ status: 'DIRTY_VACANT', isOutOfOrder: false });
      expect((await prisma.roomOutOfOrder.findUnique({ where: { id: old.id } }))).toMatchObject({ endedBy: 'EXPIRED' });

      const log = await call('GET', `/properties/${propA}/activity?action=ROOM_OUT_OF_ORDER`, { token: ownerA });
      expect(log.body.items.length).toBeGreaterThanOrEqual(1);
      expect((await call('GET', `/properties/${propA}/activity?action=ROOM_BACK_IN_SERVICE`, { token: ownerA })).body.items.length).toBeGreaterThanOrEqual(2);
    } finally {
      await prisma.task.deleteMany({ where: { id: { in: made } } });
      await prisma.reservation.deleteMany({ where: { id: { in: made } } });
      await prisma.room.deleteMany({ where: { id: { in: [room.id, guestRoom.id] } } });
    }
  });

  it('handles rooms that were already flagged out of order before days and reasons were recorded', async () => {
    const R = (id: string) => `/properties/${propA}/rooms/${id}/out-of-order`;
    const today = todayIn('America/Chicago');
    const a = await prisma.room.create({ data: { propertyId: propA, number: 'LEG1', status: 'OUT_OF_ORDER', isOutOfOrder: true } as any });
    const b = await prisma.room.create({ data: { propertyId: propA, number: 'LEG2', status: 'OUT_OF_ORDER', isOutOfOrder: true } as any });
    try {
      const list = await call('GET', `/properties/${propA}/rooms/out-of-order`, { token: ownerA });
      const row = list.body.find((x: any) => x.number === 'LEG1');
      expect(row).toMatchObject({ noRecord: true, reason: null, endDate: null, daysLeft: null });
      expect((await call('GET', R(a.id), { token: ownerA })).body).toMatchObject({ current: null, noRecord: true });
      expect((await call('PATCH', R(a.id), { token: ownerA, json: { reason: 'Painting' } })).status).toBe(400);
      // the planner leaves it alone and the status cannot be moved by hand
      expect((await call('PATCH', `/properties/${propA}/rooms/${a.id}/status`, { token: ownerA, json: { status: 'DIRTY_VACANT' } })).status).toBe(400);

      const adopt = await call('POST', R(a.id), { token: ownerA, json: { days: 10, reason: 'Roof leak repair' } });
      expect(adopt.status).toBe(201);
      expect(adopt.body).toMatchObject({ endDate: addDays(today, 10), reason: 'Roof leak repair' });
      const after = (await call('GET', `/properties/${propA}/rooms/out-of-order`, { token: ownerA })).body.find((x: any) => x.number === 'LEG1');
      expect(after).toMatchObject({ noRecord: false, daysLeft: 10 });

      const back = await call('POST', `${R(b.id)}/return`, { token: ownerA });
      expect(back.body.status).toBe('DIRTY_VACANT');
      expect(await prisma.room.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'DIRTY_VACANT', isOutOfOrder: false });
      expect((await call('POST', `${R(b.id)}/return`, { token: ownerA })).status).toBe(404);
    } finally {
      await prisma.room.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    }
  });

  it('files a work order without details, and lets only a manager correct it, keeping the earlier wording', async () => {
    const made = await call('POST', `/properties/${propA}/maintenance`, { token: ownerA, json: { title: 'Door sticks', roomId: rooms['101'] } });
    expect(made.status).toBe(201);
    expect(made.body.description).toBe('');
    const id = made.body.id;
    const url = `/properties/${propA}/maintenance/${id}`;
    const area = rooms.lobby;

    const ok = await call('PATCH', url, { token: ownerA, json: { title: '  Lobby door sticks ', description: 'Front entrance', areaId: area } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ title: 'Lobby door sticks', description: 'Front entrance', affectsRoomStatus: false, room: null });
    expect(ok.body.area.id).toBe(area);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { resourceId: id, action: 'MAINTENANCE_UPDATED' } });
    expect(log.details).toMatchObject({ previous: { title: 'Door sticks', description: '', roomId: rooms['101'] }, note: 'Changed title, details, place' });

    expect((await call('PATCH', url, { token: ownerA, json: { title: '   ' } })).status).toBe(400);
    expect((await call('PATCH', url, { token: ownerA, json: { roomId: rooms['101'], areaId: area } })).status).toBe(400);
    expect((await call('PATCH', url, { token: ownerA, json: { roomId: 'not-a-room' } })).status).toBe(400);
    expect((await call('PATCH', url, { token: techToken, json: { title: 'Changed by staff' } })).status).toBe(403);
    expect((await call('PATCH', url, { token: ownerB, json: { title: 'Changed by another hotel' } })).status).toBeGreaterThanOrEqual(403);
  });

  it('lets a manager delete one or several jobs and work orders, keeping finished cleaning records and a log of what went', async () => {
    const job = async (room: string, type = 'CLEANING_DEEP') => {
      const made = await call('POST', `/properties/${propA}/tasks`, { token: ownerA, json: { type, title: `Delete check ${room}`, roomId: rooms[room] } });
      expect(made.status).toBe(201);
      return made.body.id as string;
    };
    const [one, started, done] = [await job('101'), await job('102'), await job('101', 'CLEANING_LIGHT')];
    expect(new Set([one, started, done]).size).toBe(3);
    await prisma.task.update({ where: { id: started }, data: { status: 'IN_PROGRESS', startedAt: new Date() } });
    await prisma.task.update({ where: { id: done }, data: { status: 'COMPLETED', completedAt: new Date() } });
    await prisma.room.update({ where: { id: rooms['102'] }, data: { status: 'CLEANING_IN_PROGRESS' } });
    const url = `/properties/${propA}/tasks/delete-many`;

    expect((await call('POST', url, { token: techToken, json: { ids: [one] } })).status).toBe(403);
    expect((await call('POST', url, { token: ownerB, json: { ids: [one] } })).status).toBeGreaterThanOrEqual(403);
    expect((await call('POST', url, { token: ownerA, json: { ids: [] } })).status).toBe(400);
    expect((await call('DELETE', `/properties/${propA}/tasks/${done}`, { token: ownerA })).status).toBe(400);

    const res = await call('POST', url, { token: ownerA, json: { ids: [one, started, done] } });
    expect(res.body).toEqual({ deleted: 2, kept: 1 });
    expect((await prisma.task.findMany({ where: { id: { in: [one, started, done] } } })).map(t => t.id)).toEqual([done]);
    expect((await prisma.room.findUniqueOrThrow({ where: { id: rooms['102'] } })).status).toBe('DIRTY_VACANT');
    expect(await prisma.auditLog.count({ where: { action: 'TASK_DELETED', resourceId: { in: [one, started] } } })).toBe(2);

    const wo = await call('POST', `/properties/${propA}/maintenance`, { token: ownerA, json: { title: 'Remove me', roomId: rooms['101'] } });
    const woUrl = `/properties/${propA}/maintenance/delete-many`;
    expect((await call('POST', woUrl, { token: techToken, json: { ids: [wo.body.id] } })).status).toBe(403);
    expect((await call('POST', woUrl, { token: ownerA, json: { ids: [wo.body.id] } })).body).toEqual({ deleted: 1 });
    expect(await prisma.maintenanceReport.findUnique({ where: { id: wo.body.id } })).toBeNull();
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'MAINTENANCE_DELETED', resourceId: wo.body.id } });
    expect(log.details).toMatchObject({ title: 'Remove me', job: 'Room 101' });
  });

  it('stops a login the moment it is turned off, and when the employee leaves', async () => {
    const off = await call('PATCH', `/properties/${propA}/employees/${emp.hk}/account`, { token: ownerA, json: { status: 'disabled' } });
    expect(off.status).toBe(200);
    expect((await call('GET', '/auth/me', { token: hkToken })).status).toBe(401);
    expect((await call('POST', '/auth/login', { json: { email: hkEmail, password: GOOD_PASSWORD } })).status).toBe(401);
    const on = await call('PATCH', `/properties/${propA}/employees/${emp.hk}/account`, { token: ownerA, json: { status: 'active' } });
    expect(on.status).toBe(200);

    expect((await call('GET', '/auth/me', { token: hk2Token })).status).toBe(200);
    expect((await call('DELETE', `/properties/${propA}/employees/${emp.hk2}`, { token: ownerA })).status).toBe(200);
    expect((await call('GET', '/auth/me', { token: hk2Token })).status).toBe(401);
    expect((await prisma.user.findUnique({ where: { employeeId: emp.hk2 } }))!.status).toBe('disabled');

    await prisma.employee.update({ where: { id: emp.tech }, data: { status: 'INACTIVE' } });
    expect((await call('GET', `/properties/${propA}/my/maintenance/jobs`, { token: techToken })).status).toBe(401);
  });

  it('sets check-out priority from arrivals and ready rooms, not high for every check-out', async () => {
    const org = (await prisma.property.findUniqueOrThrow({ where: { id: propA } })).organizationId;
    const prop = (await prisma.property.create({ data: { organizationId: org, name: 'ZZ PRIO', code: `E2EP${RUN}`, timezone: 'America/Chicago' } as any })).id;
    const king = (await prisma.roomType.create({ data: { propertyId: prop, name: 'King', code: 'K' } as any })).id;
    const room: Record<string, string> = {};
    for (const [n, status] of [['201', 'DIRTY_VACANT'], ['202', 'DIRTY_VACANT'], ['203', 'CLEAN_VACANT']]) room[n] = (await prisma.room.create({ data: { propertyId: prop, number: n, roomTypeId: king, status } as any })).id;
    const today = todayIn('America/Chicago');
    await prisma.reservation.create({ data: { propertyId: prop, roomId: room['201'], guestName: 'Test Guest', status: 'CONFIRMED', checkIn: new Date(today + 'T00:00:00.000Z'), checkOut: new Date(addDays(today, 2) + 'T00:00:00.000Z') } });

    expect((await call('POST', `/properties/${prop}/tasks/generate-daily?autoAssign=false&date=${today}`, { token: ownerA })).status).toBe(201);
    const priorities = async () => Object.fromEntries((await call('GET', `/properties/${prop}/tasks?date=${today}`, { token: ownerA })).body.map((t: any) => [t.room.number, [t.priority, t.priorityReason]]));
    expect(await priorities()).toEqual({ '201': ['HIGH', 'Guest arriving today'], '202': ['NORMAL', null] });
    expect((await call('GET', `/properties/${prop}/tasks/day-outlook`, { token: ownerA })).body).toMatchObject({ arrivalsToCome: 1, readyRooms: 1, checkoutsLeft: 2, stayoversLeft: 0, checkoutTime: '11:00' });

    await prisma.room.update({ where: { id: room['203'] }, data: { status: 'OCCUPIED_CLEAN' } });
    expect(await priorities()).toEqual({ '201': ['URGENT', 'Guest arriving today and no other King room is ready'], '202': ['HIGH', 'No King room is ready'] });
    expect((await call('GET', `/properties/${prop}/tasks?date=${today}`, { token: ownerB })).status).toBeGreaterThanOrEqual(403);

    const byHand = await prisma.task.create({ data: { propertyId: prop, roomId: room['203'], type: 'CLEANING_CHECKOUT', title: 'Manager asked', priority: 'LOW', scheduledFor: new Date(today + 'T00:00:00.000Z') } });
    await priorities();
    expect((await prisma.task.findUniqueOrThrow({ where: { id: byHand.id } })).priority).toBe('LOW');
  });

  it('gives fewer rooms to a housekeeper who already has public area work', async () => {
    const org = (await prisma.property.findUniqueOrThrow({ where: { id: propA } })).organizationId;
    const prop = (await prisma.property.create({ data: { organizationId: org, name: 'ZZ LOAD', code: `E2EL${RUN}`, timezone: 'America/Chicago' } as any })).id;
    for (const n of ['301', '302', '303', '304', '305', '306']) await prisma.room.create({ data: { propertyId: prop, number: n, status: 'DIRTY_VACANT' } as any });
    const area = (await prisma.area.create({ data: { propertyId: prop, name: 'Lobby', code: 'LOBBY' } as any })).id;
    const today = todayIn('America/Chicago');
    const day = new Date(today + 'T00:00:00.000Z');
    const person: string[] = [];
    for (const firstName of ['Ana', 'Bea']) {
      const id = (await prisma.employee.create({ data: { organizationId: org, propertyId: prop, firstName, lastName: 'Load', department: 'HOUSEKEEPING', jobRole: 'Housekeeper', status: 'ACTIVE' } as any })).id;
      await prisma.schedule.create({ data: { propertyId: prop, employeeId: id, date: day, shiftStart: new Date(day.getTime() + 15 * 3600e3), shiftEnd: new Date(day.getTime() + 23.5 * 3600e3), status: 'SCHEDULED' } as any });
      person.push(id);
    }
    const job = (await prisma.task.create({ data: { propertyId: prop, areaId: area, type: 'CLEANING_PUBLIC_AREA', title: 'Clean Lobby', status: 'ASSIGNED', assignedEmployeeId: person[0], estimatedMinutes: 120, scheduledFor: day } as any })).id;

    expect((await call('POST', `/properties/${prop}/tasks/generate-daily?autoAssign=true&date=${today}`, { token: ownerA })).status).toBe(201);
    const count = (id: string) => prisma.task.count({ where: { propertyId: prop, type: 'CLEANING_CHECKOUT', assignedEmployeeId: id } });
    expect([await count(person[0]), await count(person[1])]).toEqual([1, 5]);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: job } })).assignedEmployeeId).toBe(person[0]);
  });

  it('slows down repeated wrong passwords', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await call('POST', '/auth/login', { json: { email: `nobody-${RUN}@example.test`, password: 'wrong-password-1' } })).status);
    expect(codes[0]).toBe(401);
    expect(codes).toContain(429);
  });

  it('leaves nothing behind', async () => {
    await prisma.session.deleteMany({ where: { user: { organizationId: { in: orgIds } } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    expect(await prisma.organization.count({ where: { id: { in: orgIds } } })).toBe(0);
    expect(await prisma.user.count({ where: { organizationId: { in: orgIds } } })).toBe(0);
    expect(await prisma.maintenancePhoto.count({ where: { propertyId: { in: [propA, propB] } } })).toBe(0);
    expect(await prisma.employee.count({ where: { propertyId: { in: [propA, propB] } } })).toBe(0);
    expect(await prisma.task.count({ where: { propertyId: { in: [propA, propB] } } })).toBe(0);
    expect(await prisma.maintenanceReport.count({ where: { propertyId: { in: [propA, propB] } } })).toBe(0);
  });
});
