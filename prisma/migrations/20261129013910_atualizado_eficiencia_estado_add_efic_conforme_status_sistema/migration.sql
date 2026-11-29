-- AlterTable
ALTER TABLE "eficiencia_operacional" ADD COLUMN     "eficConforme" INTEGER;

-- AlterTable
ALTER TABLE "estado_ativo" ADD COLUMN     "statusSistema" BOOLEAN NOT NULL DEFAULT false;
