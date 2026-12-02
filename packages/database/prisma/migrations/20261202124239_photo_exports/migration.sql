-- AlterTable
ALTER TABLE "ExportJob" ADD COLUMN     "assetId" TEXT,
ADD COLUMN     "params" JSONB NOT NULL DEFAULT '{}';
