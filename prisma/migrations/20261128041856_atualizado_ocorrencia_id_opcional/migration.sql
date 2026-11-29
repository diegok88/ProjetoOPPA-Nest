-- DropForeignKey
ALTER TABLE "estado_ativo" DROP CONSTRAINT "estado_ativo_ocorrenciaId_fkey";

-- AlterTable
ALTER TABLE "estado_ativo" ALTER COLUMN "ocorrenciaId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "estado_ativo" ADD CONSTRAINT "estado_ativo_ocorrenciaId_fkey" FOREIGN KEY ("ocorrenciaId") REFERENCES "ocorrencia"("id") ON DELETE SET NULL ON UPDATE CASCADE;
