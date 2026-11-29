/*
  Warnings:

  - You are about to drop the column `estadoAtivoId` on the `ocorrencia` table. All the data in the column will be lost.
  - Added the required column `ocorrenciaId` to the `estado_ativo` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "ocorrencia" DROP CONSTRAINT "ocorrencia_estadoAtivoId_fkey";

-- DropIndex
DROP INDEX "ocorrencia_estadoAtivoId_key";

-- AlterTable
ALTER TABLE "estado_ativo" ADD COLUMN     "ocorrenciaId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "ocorrencia" DROP COLUMN "estadoAtivoId";

-- AddForeignKey
ALTER TABLE "estado_ativo" ADD CONSTRAINT "estado_ativo_ocorrenciaId_fkey" FOREIGN KEY ("ocorrenciaId") REFERENCES "ocorrencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
