# HotelOS

AI-assisted housekeeping and maintenance software for a hotel. It forecasts the cleaning workload, spots guests who may be staying on or returning, and suggests rooms from past stays. Managers plan the day from the front desk computer; housekeepers and technicians work from their phones. Everyone uses the same web address and the sign-in decides what they see.

## AI and machine learning

The models are small, explainable and run on your own computer. No guest data is sent to an outside AI service.

**Workload forecasting** ([demand-model.ts](apps/api/src/staffing/demand-model.ts), [staffing-outlook.ts](apps/api/src/staffing/staffing-outlook.ts))
- Learns from up to eight weeks of completed room cleans
- Tests three methods against past days (weekday average, last seven days, a blend of both) and uses the one with the smallest error
- Adjusts for busier or quieter recent weeks, then turns minutes into housekeepers needed per day
- Shows the confidence, the measured error and the reasons behind each number
- Follows the guest list alone until there are at least 10 days of history, so a fresh demo shows low confidence

**Repeat guest matching** ([guest-match.ts](apps/api/src/reservations/guest-match.ts))
- Scores two bookings on name, word order and a one-way fingerprint of the Rewards number
- Ranks them as strong, likely or possible matches and explains why
- A manager makes every decision. The system never merges guests by itself, and remembers the answer

**Room suggestions** ([inhouse-reconcile.ts](apps/api/src/reservations/inhouse-reconcile.ts))
- Offers a returning guest the room they had before, when it is the same room type and free
- Keeps a guest who is staying on in their current room

The forecast picks its method by backtesting, while matching and room suggestions are rule-based. There is no neural network or language model.

## What it does

**Managers**
- Room board with every room's status, and check-outs ordered by who is still arriving
- Upload the property system's guest list (PDF) to update stays and assign rooms
- Asks before treating two bookings as the same guest staying on; a matching name is never enough
- Plan the day or week, shared out by cleaning minutes per person
- Schedules, time off, overtime, public areas, out-of-order rooms
- Work orders with photos and approval, staff messages, activity log with CSV export

**Housekeepers and maintenance**
- Today's rooms or jobs in order, with start and stop
- Report a problem or guest damage with a photo
- Own schedule, history, time off and messages
- Actions taken while the wifi drops are kept on the phone and sent when it returns

## Try it on your computer

You need:

- Node.js 20 or newer
- pnpm 9 (`npm install -g pnpm@9`)
- PostgreSQL 16 or newer, or Docker to run it
- `pdftotext`, used to read guest list PDFs: `brew install poppler` on macOS, `apt install poppler-utils` on Ubuntu

### 1. Get the code

```bash
git clone https://github.com/ChrisHarryPatrick/HotelOs.git
cd HotelOs
pnpm install
```

### 2. Settings

```bash
cp .env.example .env
```

Open `.env`, choose a database password (change it in both `POSTGRES_PASSWORD` and `DATABASE_URL`) and set `JWT_ACCESS_SECRET` to a long random string. Then give the database tools their copy:

```bash
cp .env packages/database/.env
```

### 3. Database

With Docker:

```bash
docker compose up -d
```

With your own PostgreSQL, create an empty database and point `DATABASE_URL` at it.

Then create the tables and load the demo hotel:

```bash
pnpm db:generate
pnpm db:deploy
pnpm db:seed
```

### 4. Start

```bash
pnpm dev
```

Open http://localhost:3000. The API runs on port 4000.

### 5. Sign in

All demo accounts use the password `HotelOS2024!`.

| Sign in as | Email | What you see |
|---|---|---|
| Owner | admin@grandhotel.example | The manager pages, with full access |
| Housekeeping manager | manager@grandhotel.example | The manager pages |
| Supervisor | supervisor@grandhotel.example | The manager pages, with fewer permissions |
| Housekeeper | housekeeper@grandhotel.example | The phone screen with assigned rooms |
| Maintenance | maintenance@grandhotel.example | The phone screen with work orders |

To see two roles at once, use a private window for the second one.

### 6. Try the guest list import

```bash
pnpm sample:report
```

This writes two PDFs of made-up guests, dated today:

| File | What is in it |
|---|---|
| `sample-guest-history.pdf` | About 580 past stays over two months |
| `sample-guest-list.pdf` | Today's list: 59 reservations, including departures, stayovers, arrivals, later bookings, cancellations and no-shows |

Sign in as the owner and open **Import Reservations**.

1. **History first.** In the **Guest history** section at the bottom, choose `sample-guest-history.pdf` and add it. It finds 15 same-room hand-overs to answer: the same name, the name written the other way round, a shared surname only, and two different Rewards numbers under one name.
2. **Then today's list.** At the top of the page, choose `sample-guest-list.pdf`. It asks about 4 guests arriving in a room that is being vacated, offers rooms for arrivals that have none, and suggests room 305 again for Nils Lindqvist, who stayed there before.
3. **Save it**, then look at Rooms, Tasks and the Dashboard.

Run `pnpm sample:report` on the same day as `pnpm db:seed`, because the list includes the demo hotel's bookings. To start over on a later day (this erases the database):

```bash
pnpm --filter @hotelos/database reset
pnpm db:seed
```

## Phones on the same wifi

On macOS, `pnpm dev` also announces http://hotelos.local on the local network, so phones can open the app without typing numbers. Set `HOTEL_SITE_NAME` to use a different word. On other systems use the computer's IP address, for example `http://192.168.1.20:3000`.

The connection is plain HTTP and is meant for a trusted local network. Do not expose it to the internet without HTTPS.

## Before real use

- The demo password is public. Create your own accounts and disable or delete the demo hotel.
- Keep `ALLOW_REGISTRATION` and `SWAGGER_ENABLED` set to `false` unless you need them.
- Guest names are personal data. Restrict who can use the computer and back up the database.

## Tests

```bash
pnpm --filter @hotelos/api test
```

The end-to-end tests check every API route against each role. They need the database, create their own throwaway hotels and delete them afterwards:

```bash
cd apps/api
npx jest --rootDir=. --roots='<rootDir>/test' --testRegex='e2e-spec\.ts$'
```

## Project layout

```
apps/api            NestJS API
apps/web            Next.js web app
packages/database   Prisma schema, migrations and demo data
scripts             sample guest list generator
```

Built with TypeScript, NestJS 10, Next.js 14, Prisma 5, PostgreSQL, TanStack Query, Zustand and Tailwind CSS. The forecasting and matching code is plain TypeScript with no ML libraries.

## Guest list format

The import reads two PDF reports from the property system used at the hotel this was built for: the "Standard Guest List Report" (preferred, it has room numbers) and the "In House Summary". Other systems need their own parser in `apps/api/src/reservations`.
