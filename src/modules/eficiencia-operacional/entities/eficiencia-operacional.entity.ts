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

export type RegistroEficiencia = Prisma.EficienciaOperacionalGetPayload<object>;

export interface PeriodoConsolidado {
  inicio: string;
  fim: string;
  rotulo: string;
}

export interface EficienciaConsolidada {
  operadorId: string;
  periodo: PeriodoConsolidado;

  qtdRegistros: number;
  qtdDias: number;
  qtdOcorrencia: number;
  qtdFluxoOcorrencia: number;

  /* ---- SOMAS ---- */
  eficConforme: number;
  eficFalta: number;
  eficAtraso: number;
  eficAntecipado: number;

  eficSuspensao: number;
  eficAdvertencia: number;
  eficOrientacao: number;

  eficRecusado: number;
  eficAceito: number;

  eficOcorCausaOperRes: number;
  eficOcorCausaMantRes: number;
  eficOcorCausaQualRes: number;
  eficOcorOper: number;
  eficOcorSup: number;
  eficOcorMan: number;

  eficErroFalha: number;
  eficAcertoFalha: number;

  eficTempoFalha: number;
  eficTempoAtividade: number;
  eficProduzindo: number;
  eficFalha: number;
  eficParada: number;

  eficProduzindoTotal: number;
  eficFalhaTotal: number;
  eficParadaTotal: number;
  eficCompOper: number;
  eficTempEmp: number;
  eficTotalSoma: number;
  eficTotalMedia: number;
}

export interface EficienciaOperadorResumo {
  operadorId: string;
  nome: string | null;
  cracha: number | null;
  qtdRegistros: number;
  qtdDias: number;
  eficFalta: number;
  eficAtraso: number;
  eficTotalSoma: number;
  eficTotalMedia: number;
}

export interface EficienciaGestorTotal extends EficienciaConsolidada {
  gestorId: string;
  qtdOperadores: number;
  qtdOperadoresComRegistro: number;
}
