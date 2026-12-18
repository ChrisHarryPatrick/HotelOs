ALTER TABLE "maintenance_reports" ADD COLUMN "isGuestDamage" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "client_actions" (
    "userId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_actions_pkey" PRIMARY KEY ("userId","id")
);
