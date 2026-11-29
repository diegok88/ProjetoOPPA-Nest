-- AlterTable
ALTER TABLE "eficiencia_operacional" ADD COLUMN     "operadorId" TEXT;

-- AddForeignKey
ALTER TABLE "eficiencia_operacional" ADD CONSTRAINT "eficiencia_operacional_operadorId_fkey" FOREIGN KEY ("operadorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
