import { Prisma } from '@/generated/prisma/client';

export type ConsultaConfig = Omit<
  Prisma.EficienciaOperacionalFindManyArgs,
  'where' | 'skip' | 'take' | 'cursor'
>;

export const CONSULTAS = {
  eficiencia_padrao: {
    orderBy: [{ dataRegistro: 'desc' }],
  },
  eficiencia_operador: {
    orderBy: [{ dataRegistro: 'desc' }],
    include: {
      alocacao: true,
    },
  },
  eficiencia_completo: {
    orderBy: [{ dataRegistro: 'desc' }],
    include: {
      alocacao: true,
    },
  },
} satisfies Record<string, ConsultaConfig>;

export type ConsultaEficienciaOperacional = keyof typeof CONSULTAS;

export const DESVIOS = {
  com_falha: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficFalha: { gt: 0 },
  }),
  com_parada: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficParada: { gt: 0 },
  }),
  com_falta: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficFalta: { gt: 0 },
  }),
  com_advertencia: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficAdvertencia: { gt: 0 },
  }),
  sem_eficiencia_total: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficTotal: null,
  }),
  abaixo_da_meta: (): Prisma.EficienciaOperacionalWhereInput => ({
    eficTotal: { lt: 100 },
  }),
} satisfies Record<string, () => Prisma.EficienciaOperacionalWhereInput>;

export type RecorteEficienciaOperacional = keyof typeof DESVIOS;
