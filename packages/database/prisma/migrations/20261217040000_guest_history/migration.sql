CREATE TABLE "guest_stay_history" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "confirmationNumber" TEXT NOT NULL,
    "guestName" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "memberHash" TEXT,
    "roomNumber" TEXT,
    "roomTypeCode" TEXT,
    "arrive" DATE NOT NULL,
    "depart" DATE NOT NULL,
    "nights" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'GUEST_LIST',
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "guest_stay_history_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "guest_stay_history_propertyId_confirmationNumber_key" ON "guest_stay_history"("propertyId", "confirmationNumber");
CREATE INDEX "guest_stay_history_propertyId_roomNumber_arrive_idx" ON "guest_stay_history"("propertyId", "roomNumber", "arrive");
CREATE INDEX "guest_stay_history_propertyId_memberHash_idx" ON "guest_stay_history"("propertyId", "memberHash");
CREATE INDEX "guest_stay_history_propertyId_nameKey_idx" ON "guest_stay_history"("propertyId", "nameKey");
ALTER TABLE "guest_stay_history" ADD CONSTRAINT "guest_stay_history_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "guest_link_decisions" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "departingConfirm" TEXT NOT NULL,
    "arrivingConfirm" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "guest_link_decisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "guest_link_decisions_propertyId_departingConfirm_arrivingCo_key" ON "guest_link_decisions"("propertyId", "departingConfirm", "arrivingConfirm");
ALTER TABLE "guest_link_decisions" ADD CONSTRAINT "guest_link_decisions_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
