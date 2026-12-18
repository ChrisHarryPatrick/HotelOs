import { PrismaClient, UserRole, RoomStatus, ReservationStatus, TaskStatus, TaskType, TaskPriority, AreaCategory, Department, EmployeeStatus, EmploymentType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding HotelOS demo data...');

  const org = await prisma.organization.upsert({
    where: { slug: 'grand-hotel-group' },
    update: {},
    create: {
      name: 'Grand Hotel Group',
      slug: 'grand-hotel-group',
      plan: 'PROFESSIONAL',
      status: 'ACTIVE',
    },
  });

  const property = await prisma.property.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'GHG-MAIN' } },
    update: {},
    create: {
      organizationId: org.id,
      name: 'The Grand Hotel',
      code: 'GHG-MAIN',
      address: {
        street: '1 Grand Plaza',
        city: 'New York',
        state: 'NY',
        postcode: '10001',
        country: 'US',
      },
      phone: '+1 212 555 0100',
      email: 'ops@grandhotel.example',
      timezone: 'America/New_York',
      currency: 'USD',
      locale: 'en',
    },
  });

  const mainTower = await prisma.building.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'MAIN' } },
    update: {},
    create: { propertyId: property.id, name: 'Main Tower', code: 'MAIN', floorCount: 10 },
  });

  const annexBuilding = await prisma.building.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'ANNEX' } },
    update: {},
    create: { propertyId: property.id, name: 'Garden Annex', code: 'ANNEX', floorCount: 4 },
  });

  const floorDefs = [
    { number: 1, name: 'Ground Floor', buildingId: mainTower.id },
    { number: 2, name: 'Floor 2', buildingId: mainTower.id },
    { number: 3, name: 'Floor 3', buildingId: mainTower.id },
    { number: 4, name: 'Floor 4', buildingId: mainTower.id },
    { number: 5, name: 'Floor 5', buildingId: mainTower.id },
    { number: 6, name: 'Floor 6', buildingId: mainTower.id },
    { number: 7, name: 'Floor 7', buildingId: mainTower.id },
    { number: 8, name: 'Floor 8', buildingId: mainTower.id },
    { number: 1, name: 'Annex Ground', buildingId: annexBuilding.id },
    { number: 2, name: 'Annex Floor 2', buildingId: annexBuilding.id },
  ];

  const floors: Record<string, any> = {};
  for (const f of floorDefs) {
    const floor = await prisma.floor.upsert({
      where: { propertyId_buildingId_number: { propertyId: property.id, buildingId: f.buildingId, number: f.number } },
      update: {},
      create: { propertyId: property.id, buildingId: f.buildingId, number: f.number, name: f.name },
    });
    floors[`${f.buildingId}-${f.number}`] = floor;
  }

  const stdType = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'NK1' } },
    update: {},
    create: { propertyId: property.id, name: 'Standard', code: 'NK1', maxOccupancy: 2, checkoutMinutes: 30, stayoverMinutes: 20 },
  });
  const dlxType = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'NQQ1' } },
    update: {},
    create: { propertyId: property.id, name: 'Deluxe', code: 'NQQ1', maxOccupancy: 2, checkoutMinutes: 35, stayoverMinutes: 25 },
  });
  const suiteType = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'SU1' } },
    update: {},
    create: { propertyId: property.id, name: 'Suite', code: 'SU1', maxOccupancy: 4, checkoutMinutes: 50, stayoverMinutes: 35 },
  });
  const presType = await prisma.roomType.upsert({
    where: { propertyId_code: { propertyId: property.id, code: 'SU2' } },
    update: {},
    create: { propertyId: property.id, name: 'Presidential Suite', code: 'SU2', maxOccupancy: 6, checkoutMinutes: 90, stayoverMinutes: 60 },
  });

  const roomDefs = [
    { number: '101', floorKey: `${mainTower.id}-1`, type: stdType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: '102', floorKey: `${mainTower.id}-1`, type: stdType.id, status: RoomStatus.DIRTY_VACANT },
    { number: '103', floorKey: `${mainTower.id}-1`, type: stdType.id, status: RoomStatus.CLEAN_VACANT },
    { number: '104', floorKey: `${mainTower.id}-1`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '105', floorKey: `${mainTower.id}-1`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '201', floorKey: `${mainTower.id}-2`, type: stdType.id, status: RoomStatus.CLEANING_IN_PROGRESS },
    { number: '202', floorKey: `${mainTower.id}-2`, type: stdType.id, status: RoomStatus.CLEAN_AWAITING_INSPECTION },
    { number: '203', floorKey: `${mainTower.id}-2`, type: stdType.id, status: RoomStatus.INSPECTED_READY },
    { number: '204', floorKey: `${mainTower.id}-2`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '205', floorKey: `${mainTower.id}-2`, type: dlxType.id, status: RoomStatus.OCCUPIED_SERVICE_REQUIRED },
    { number: '208', floorKey: `${mainTower.id}-2`, type: stdType.id, status: RoomStatus.MAINTENANCE_REQUIRED },
    { number: '301', floorKey: `${mainTower.id}-3`, type: stdType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: '302', floorKey: `${mainTower.id}-3`, type: stdType.id, status: RoomStatus.DIRTY_VACANT },
    { number: '303', floorKey: `${mainTower.id}-3`, type: stdType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '304', floorKey: `${mainTower.id}-3`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '305', floorKey: `${mainTower.id}-3`, type: dlxType.id, status: RoomStatus.CLEAN_VACANT },
    { number: '401', floorKey: `${mainTower.id}-4`, type: stdType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '402', floorKey: `${mainTower.id}-4`, type: stdType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '403', floorKey: `${mainTower.id}-4`, type: dlxType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: '404', floorKey: `${mainTower.id}-4`, type: dlxType.id, status: RoomStatus.DIRTY_VACANT },
    { number: '405', floorKey: `${mainTower.id}-4`, type: dlxType.id, status: RoomStatus.INSPECTED_READY },
    { number: '501', floorKey: `${mainTower.id}-5`, type: suiteType.id, status: RoomStatus.OCCUPIED_CLEAN, isVip: true },
    { number: '502', floorKey: `${mainTower.id}-5`, type: suiteType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '503', floorKey: `${mainTower.id}-5`, type: suiteType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: '504', floorKey: `${mainTower.id}-5`, type: suiteType.id, status: RoomStatus.CLEAN_VACANT },
    { number: '601', floorKey: `${mainTower.id}-6`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '602', floorKey: `${mainTower.id}-6`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '603', floorKey: `${mainTower.id}-6`, type: dlxType.id, status: RoomStatus.DIRTY_VACANT },
    { number: '604', floorKey: `${mainTower.id}-6`, type: dlxType.id, status: RoomStatus.CLEAN_VACANT },
    { number: '701', floorKey: `${mainTower.id}-7`, type: dlxType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '702', floorKey: `${mainTower.id}-7`, type: dlxType.id, status: RoomStatus.DO_NOT_DISTURB },
    { number: '703', floorKey: `${mainTower.id}-7`, type: suiteType.id, status: RoomStatus.OCCUPIED_CLEAN },
    { number: '704', floorKey: `${mainTower.id}-7`, type: suiteType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: '801', floorKey: `${mainTower.id}-8`, type: presType.id, status: RoomStatus.OCCUPIED_CLEAN, isVip: true },
    { number: '802', floorKey: `${mainTower.id}-8`, type: presType.id, status: RoomStatus.CLEAN_VACANT },
    { number: 'A101', floorKey: `${annexBuilding.id}-1`, type: stdType.id, status: RoomStatus.CLEAN_VACANT },
    { number: 'A102', floorKey: `${annexBuilding.id}-1`, type: stdType.id, status: RoomStatus.CLEAN_VACANT },
    { number: 'A103', floorKey: `${annexBuilding.id}-1`, type: stdType.id, status: RoomStatus.DIRTY_VACANT },
    { number: 'A104', floorKey: `${annexBuilding.id}-1`, type: dlxType.id, status: RoomStatus.CHECKOUT_PENDING },
    { number: 'A201', floorKey: `${annexBuilding.id}-2`, type: dlxType.id, status: RoomStatus.CLEAN_VACANT },
    { number: 'A202', floorKey: `${annexBuilding.id}-2`, type: dlxType.id, status: RoomStatus.CLEAN_VACANT },
    { number: 'A203', floorKey: `${annexBuilding.id}-2`, type: suiteType.id, status: RoomStatus.INSPECTED_READY },
  ];

  const rooms: Record<string, any> = {};
  for (const r of roomDefs) {
    const floor = floors[r.floorKey];
    const room = await prisma.room.upsert({
      where: { propertyId_number: { propertyId: property.id, number: r.number } },
      update: { status: r.status },
      create: {
        propertyId: property.id,
        buildingId: floor.buildingId,
        floorId: floor.id,
        roomTypeId: r.type,
        number: r.number,
        status: r.status,
        isVip: (r as any).isVip ?? false,
      },
    });
    rooms[r.number] = room;
  }

  const areaDefs = [
    { name: 'Main Lobby', code: 'LOBBY-1', category: AreaCategory.LOBBY, floorKey: `${mainTower.id}-1`, freq: 60, mins: 20 },
    { name: 'Front Desk', code: 'RECEP-1', category: AreaCategory.RECEPTION, floorKey: `${mainTower.id}-1`, freq: 120, mins: 15 },
    { name: 'Ground Floor Hallway', code: 'HALL-1', category: AreaCategory.HALLWAY, floorKey: `${mainTower.id}-1`, freq: 180, mins: 10 },
    { name: 'Main Elevator Bank', code: 'ELEV-1', category: AreaCategory.ELEVATOR, floorKey: `${mainTower.id}-1`, freq: 120, mins: 10 },
    { name: 'Ground Floor Restrooms', code: 'REST-1', category: AreaCategory.PUBLIC_RESTROOM, floorKey: `${mainTower.id}-1`, freq: 90, mins: 15 },
    { name: 'The Grand Restaurant', code: 'REST-G', category: AreaCategory.RESTAURANT, floorKey: `${mainTower.id}-1`, freq: 180, mins: 45 },
    { name: 'Breakfast Room', code: 'BFAST-1', category: AreaCategory.BREAKFAST_ROOM, floorKey: `${mainTower.id}-2`, freq: 240, mins: 30 },
    { name: 'Conference Room A', code: 'CONF-A', category: AreaCategory.CONFERENCE_ROOM, floorKey: `${mainTower.id}-3`, freq: 480, mins: 25 },
    { name: 'Conference Room B', code: 'CONF-B', category: AreaCategory.CONFERENCE_ROOM, floorKey: `${mainTower.id}-3`, freq: 480, mins: 25 },
    { name: 'Fitness Center', code: 'GYM-1', category: AreaCategory.FITNESS_CENTER, floorKey: `${mainTower.id}-4`, freq: 120, mins: 30 },
    { name: 'Rooftop Pool Deck', code: 'POOL-1', category: AreaCategory.POOL_AREA, floorKey: `${mainTower.id}-8`, freq: 180, mins: 40 },
    { name: 'Staff Break Room', code: 'STAFF-1', category: AreaCategory.EMPLOYEE_AREA, floorKey: `${mainTower.id}-1`, freq: 480, mins: 20 },
    { name: 'Housekeeping Storage', code: 'STOR-1', category: AreaCategory.STORAGE, floorKey: `${mainTower.id}-1`, freq: 1440, mins: 15 },
    { name: 'Laundry Room', code: 'LAUN-1', category: AreaCategory.LAUNDRY, floorKey: `${mainTower.id}-1`, freq: 480, mins: 20 },
    { name: 'Garden Patio', code: 'OUT-1', category: AreaCategory.OUTDOOR, floorKey: `${annexBuilding.id}-1`, freq: 240, mins: 25 },
    { name: 'Annex Lobby', code: 'LOBBY-A', category: AreaCategory.LOBBY, floorKey: `${annexBuilding.id}-1`, freq: 120, mins: 15 },
  ];

  for (const a of areaDefs) {
    const floor = floors[a.floorKey];
    await prisma.area.upsert({
      where: { propertyId_code: { propertyId: property.id, code: a.code } },
      update: {},
      create: {
        propertyId: property.id,
        buildingId: floor.buildingId,
        floorId: floor.id,
        name: a.name,
        code: a.code,
        category: a.category,
        cleaningFrequencyMinutes: a.freq,
        estimatedMinutes: a.mins,
      },
    });
  }

  // Users - admin gets propertyId so they see data immediately
  const passwordHash = await bcrypt.hash('HotelOS2024!', 12);

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@grandhotel.example' },
    update: { propertyId: property.id },
    create: {
      organizationId: org.id,
      propertyId: property.id,
      email: 'admin@grandhotel.example',
      passwordHash,
      firstName: 'Alex',
      lastName: 'Harrison',
      role: UserRole.ORG_OWNER,
    },
  });

  const managerUser = await prisma.user.upsert({
    where: { email: 'manager@grandhotel.example' },
    update: { propertyId: property.id },
    create: {
      organizationId: org.id,
      propertyId: property.id,
      email: 'manager@grandhotel.example',
      passwordHash,
      firstName: 'Maria',
      lastName: 'Santos',
      role: UserRole.HOUSEKEEPING_MANAGER,
    },
  });

  const supervisorUser = await prisma.user.upsert({
    where: { email: 'supervisor@grandhotel.example' },
    update: { propertyId: property.id },
    create: {
      organizationId: org.id,
      propertyId: property.id,
      email: 'supervisor@grandhotel.example',
      passwordHash,
      firstName: 'James',
      lastName: 'Chen',
      role: UserRole.HOUSEKEEPING_SUPERVISOR,
    },
  });

  const employeeDefs = [
    { firstName: 'Maria', lastName: 'Santos', jobRole: 'Housekeeping Manager', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 0, maxHours: 8 },
    { firstName: 'James', lastName: 'Chen', jobRole: 'Housekeeping Supervisor', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 5, maxHours: 8 },
    { firstName: 'Ana', lastName: 'Rivera', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 15, maxHours: 8 },
    { firstName: 'Patrick', lastName: 'Murphy', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 15, maxHours: 8 },
    { firstName: 'Yuki', lastName: 'Tanaka', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 15, maxHours: 8 },
    { firstName: 'Sofia', lastName: 'Petrov', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.PART_TIME, maxRooms: 8, maxHours: 5 },
    { firstName: 'David', lastName: 'Osei', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 15, maxHours: 8 },
    { firstName: 'Elena', lastName: 'Vasquez', jobRole: 'Housekeeper', department: Department.HOUSEKEEPING, employmentType: EmploymentType.FULL_TIME, maxRooms: 15, maxHours: 8 },
    { firstName: 'Tom', lastName: 'Wright', jobRole: 'Maintenance Technician', department: Department.MAINTENANCE, employmentType: EmploymentType.FULL_TIME, maxRooms: 0, maxHours: 8 },
    { firstName: 'Lucia', lastName: 'Moreno', jobRole: 'Maintenance Technician', department: Department.MAINTENANCE, employmentType: EmploymentType.FULL_TIME, maxRooms: 0, maxHours: 8 },
  ];

  const employees: any[] = [];
  for (const e of employeeDefs) {
    let userId: string | undefined;
    if (e.firstName === 'Maria' && e.lastName === 'Santos') userId = managerUser.id;
    if (e.firstName === 'James' && e.lastName === 'Chen') userId = supervisorUser.id;

    const empNumber = `EMP-${e.firstName.toUpperCase()}-${e.lastName.toUpperCase()}`;
    let emp = await prisma.employee.findFirst({
      where: { propertyId: property.id, firstName: e.firstName, lastName: e.lastName },
    });

    if (!emp) {
      emp = await prisma.employee.create({
        data: {
          organizationId: org.id,
          propertyId: property.id,
          userId,
          employeeNumber: empNumber,
          firstName: e.firstName,
          lastName: e.lastName,
          department: e.department,
          jobRole: e.jobRole,
          employmentType: e.employmentType,
          status: EmployeeStatus.ACTIVE,
          maxDailyRooms: e.maxRooms,
          maxDailyHours: e.maxHours,
        },
      });
    }
    employees.push(emp);
  }

  const [maria, james, ana, patrick, yuki, sofia, david, elena, tom, lucia] = employees;

  const staffLogins = [
    { employee: ana, email: 'housekeeper@grandhotel.example', role: UserRole.HOUSEKEEPER },
    { employee: tom, email: 'maintenance@grandhotel.example', role: UserRole.MAINTENANCE_EMPLOYEE },
  ];
  for (const { employee, email, role } of staffLogins) {
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        organizationId: org.id,
        propertyId: property.id,
        employeeId: employee.id,
        email,
        passwordHash,
        firstName: employee.firstName,
        lastName: employee.lastName,
        role,
      },
    });
    await prisma.employee.update({ where: { id: employee.id }, data: { userId: user.id } });
  }

  // Dates are stored as the hotel's calendar day, whatever time zone this computer is in
  const hotelDate = new Intl.DateTimeFormat('en-CA', { timeZone: property.timezone }).format(new Date());
  const today = new Date(`${hotelDate}T00:00:00.000Z`);

  const shiftStart = new Date(today); shiftStart.setUTCHours(13, 0, 0, 0);
  const shiftEnd = new Date(today); shiftEnd.setUTCHours(21, 0, 0, 0);
  const breakStart = new Date(today); breakStart.setUTCHours(17, 0, 0, 0);
  const breakEnd = new Date(today); breakEnd.setUTCHours(17, 30, 0, 0);

  for (const emp of [maria, james, ana, patrick, yuki, david, elena, tom]) {
    await prisma.schedule.upsert({
      where: { employeeId_date: { employeeId: emp.id, date: today } },
      update: {},
      create: {
        propertyId: property.id,
        employeeId: emp.id,
        date: today,
        shiftStart,
        shiftEnd,
        breakStart,
        breakEnd,
        status: 'IN_PROGRESS',
      },
    });
  }

  const checkInToday = new Date(today);
  const checkOutToday = new Date(today);
  const checkOutTomorrow = new Date(today); checkOutTomorrow.setUTCDate(today.getUTCDate() + 1);
  const checkOutIn3 = new Date(today); checkOutIn3.setUTCDate(today.getUTCDate() + 3);
  const checkInYesterday = new Date(today); checkInYesterday.setUTCDate(today.getUTCDate() - 1);
  const checkInMinus3 = new Date(today); checkInMinus3.setUTCDate(today.getUTCDate() - 3);

  const reservationDefs = [
    { roomNumber: '301', guestName: 'David Thompson', checkIn: checkInMinus3, checkOut: checkOutToday, status: ReservationStatus.CHECKED_IN },
    { roomNumber: '301', guestName: 'David Thompson', checkIn: checkInToday, checkOut: checkOutIn3, status: ReservationStatus.CONFIRMED, backToBackConfidence: 0.75 },
    { roomNumber: '104', guestName: 'Sarah Williams', checkIn: checkInYesterday, checkOut: checkOutTomorrow, status: ReservationStatus.CHECKED_IN },
    { roomNumber: '501', guestName: 'Mr & Mrs Chen', checkIn: checkInYesterday, checkOut: checkOutIn3, status: ReservationStatus.CHECKED_IN, isVip: true },
    { roomNumber: '201', guestName: 'James Porter', checkIn: checkInToday, checkOut: checkOutTomorrow, status: ReservationStatus.CONFIRMED },
    { roomNumber: '403', guestName: 'Linda Foster', checkIn: checkInMinus3, checkOut: checkOutToday, status: ReservationStatus.CHECKED_IN },
    { roomNumber: '503', guestName: 'Robert King', checkIn: checkInMinus3, checkOut: checkOutToday, status: ReservationStatus.CHECKED_IN },
  ];

  for (const r of reservationDefs) {
    const room = rooms[r.roomNumber];
    if (!room) continue;
    await prisma.reservation.create({
      data: {
        propertyId: property.id,
        roomId: room.id,
        guestName: r.guestName,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        status: r.status,
        isVip: (r as any).isVip ?? false,
        backToBackConfidence: (r as any).backToBackConfidence,
      },
    });
  }

  const taskDefs = [
    { roomNumber: '101', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 101', priority: TaskPriority.HIGH, status: TaskStatus.PENDING, assignedEmployee: ana },
    { roomNumber: '102', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 102', priority: TaskPriority.NORMAL, status: TaskStatus.ASSIGNED, assignedEmployee: patrick },
    { roomNumber: '201', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 201', priority: TaskPriority.HIGH, status: TaskStatus.IN_PROGRESS, assignedEmployee: yuki },
    { roomNumber: '302', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 302', priority: TaskPriority.NORMAL, status: TaskStatus.PENDING },
    { roomNumber: '403', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 403', priority: TaskPriority.HIGH, status: TaskStatus.ASSIGNED, assignedEmployee: david },
    { roomNumber: '503', type: TaskType.CLEANING_CHECKOUT, title: 'Checkout clean - Room 503', priority: TaskPriority.URGENT, status: TaskStatus.PENDING },
    { roomNumber: '104', type: TaskType.CLEANING_STAYOVER, title: 'Stayover service - Room 104', priority: TaskPriority.NORMAL, status: TaskStatus.COMPLETED, assignedEmployee: elena },
    { roomNumber: '304', type: TaskType.CLEANING_STAYOVER, title: 'Stayover service - Room 304', priority: TaskPriority.NORMAL, status: TaskStatus.ASSIGNED, assignedEmployee: sofia },
    { roomNumber: '501', type: TaskType.CLEANING_STAYOVER, title: 'VIP stayover service - Room 501', priority: TaskPriority.URGENT, status: TaskStatus.PENDING, assignedEmployee: maria },
    { roomNumber: '208', type: TaskType.MAINTENANCE, title: 'Repair leaking tap - Room 208', priority: TaskPriority.HIGH, status: TaskStatus.ASSIGNED, assignedEmployee: tom },
  ];

  const startedAt = new Date(); startedAt.setHours(startedAt.getHours() - 1);

  for (const t of taskDefs) {
    const room = rooms[t.roomNumber];
    if (!room) continue;
    await prisma.task.create({
      data: {
        propertyId: property.id,
        roomId: room.id,
        type: t.type,
        title: t.title,
        priority: t.priority,
        status: t.status,
        assignedEmployeeId: t.assignedEmployee?.id,
        scheduledFor: today,
        startedAt: t.status === TaskStatus.IN_PROGRESS ? startedAt : null,
        completedAt: t.status === TaskStatus.COMPLETED ? new Date() : null,
        estimatedMinutes: 30,
      },
    });
  }

  await prisma.maintenanceReport.create({
    data: {
      propertyId: property.id,
      roomId: rooms['208']?.id,
      reportingEmployeeId: james.id,
      assignedTechnicianId: tom.id,
      title: 'Bathroom tap leaking',
      description: 'Guest reported constant drip from bathroom tap. Water pressure also low.',
      priority: TaskPriority.HIGH,
      status: 'ASSIGNED',
      affectsRoomStatus: true,
    },
  });

  console.log('\n✅ Seed complete!\n');
  console.log('  Admin:      admin@grandhotel.example      / HotelOS2024!');
  console.log('  Manager:    manager@grandhotel.example    / HotelOS2024!');
  console.log('  Supervisor: supervisor@grandhotel.example / HotelOS2024!');
  console.log('  Housekeeper: housekeeper@grandhotel.example / HotelOS2024!');
  console.log('  Maintenance: maintenance@grandhotel.example / HotelOS2024!');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
