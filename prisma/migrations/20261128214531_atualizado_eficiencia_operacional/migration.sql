/*
  Warnings:

  - You are about to drop the column `operadorId` on the `eficiencia_operacional` table. All the data in the column will be lost.
  - Added the required column `alocacaoId` to the `eficiencia_operacional` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "eficiencia_operacional" DROP CONSTRAINT "eficiencia_operacional_operadorId_fkey";

-- AlterTable
ALTER TABLE "eficiencia_operacional" DROP COLUMN "operadorId",
ADD COLUMN     "alocacaoId" TEXT NOT NULL;

-- AddForeignKey
ALTER TABLE "eficiencia_operacional" ADD CONSTRAINT "eficiencia_operacional_alocacaoId_fkey" FOREIGN KEY ("alocacaoId") REFERENCES "alocacao_operacional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
