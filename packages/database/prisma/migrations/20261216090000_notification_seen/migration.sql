-- CreateTable
CREATE TABLE "notification_seen" (
    "userId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_seen_pkey" PRIMARY KEY ("userId","itemKey")
);

-- AddForeignKey
ALTER TABLE "notification_seen" ADD CONSTRAINT "notification_seen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
