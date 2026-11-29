import {
  EficienciaOperacional as EficienciaOperacionalModel,
  Prisma,
} from '@/generated/prisma/client';

export type EficienciaOperacional = EficienciaOperacionalModel;

export type EficienciaOperacionalRelacao =
  Prisma.EficienciaOperacionalGetPayload<{
    include: {
      alocacao: true;
    };
  }>;

export type EficienciaOperacionalListagem =
  | EficienciaOperacional
  | EficienciaOperacionalRelacao;
