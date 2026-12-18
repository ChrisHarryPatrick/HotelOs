-- CreateTable
CREATE TABLE "message_images" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "message_images_messageId_idx" ON "message_images"("messageId");

-- AddForeignKey
ALTER TABLE "message_images" ADD CONSTRAINT "message_images_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

