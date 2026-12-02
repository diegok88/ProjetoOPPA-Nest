/*
  Warnings:

  - A unique constraint covering the columns `[operadorId,diaOperacional,turno]` on the table `eficiencia_operacional` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "eficiencia_operacional" DROP CONSTRAINT "eficiencia_operacional_alocacaoId_fkey";

-- AlterTable
ALTER TABLE "eficiencia_operacional" ADD COLUMN     "diaOperacional" TEXT,
ADD COLUMN     "turno" "TipoTurno",
ALTER COLUMN "alocacaoId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "eficiencia_operacional_diaOperacional_turno_idx" ON "eficiencia_operacional"("diaOperacional", "turno");

-- CreateIndex
CREATE INDEX "eficiencia_operacional_alocacaoId_idx" ON "eficiencia_operacional"("alocacaoId");

-- CreateIndex
CREATE UNIQUE INDEX "eficiencia_operacional_operadorId_diaOperacional_turno_key" ON "eficiencia_operacional"("operadorId", "diaOperacional", "turno");

-- AddForeignKey
ALTER TABLE "eficiencia_operacional" ADD CONSTRAINT "eficiencia_operacional_alocacaoId_fkey" FOREIGN KEY ("alocacaoId") REFERENCES "alocacao_operacional"("id") ON DELETE SET NULL ON UPDATE CASCADE;
