/*
  Warnings:

  - You are about to drop the column `parts` on the `UploadSession` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "UploadSession" DROP COLUMN "parts";

-- CreateTable
CREATE TABLE "UploadPart" (
    "sessionId" TEXT NOT NULL,
    "partNumber" INTEGER NOT NULL,
    "etag" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadPart_pkey" PRIMARY KEY ("sessionId","partNumber")
);

-- AddForeignKey
ALTER TABLE "UploadPart" ADD CONSTRAINT "UploadPart_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "UploadSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
