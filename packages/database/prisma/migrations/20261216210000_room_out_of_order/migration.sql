CREATE TABLE "room_out_of_order" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "returnedAt" TIMESTAMP(3),
    "returnedById" TEXT,
    "endedBy" TEXT,

    CONSTRAINT "room_out_of_order_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "room_out_of_order_roomId_returnedAt_idx" ON "room_out_of_order"("roomId", "returnedAt");
CREATE INDEX "room_out_of_order_propertyId_returnedAt_idx" ON "room_out_of_order"("propertyId", "returnedAt");

ALTER TABLE "room_out_of_order" ADD CONSTRAINT "room_out_of_order_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
