import { BadRequestException, Injectable } from '@nestjs/common';
import { TipoEscala } from '@/generated/prisma/enums';
import { ResultadoEscala } from './entities/gerador-escala.entity';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const TAMANHO_CICLO = 8;
const FUSO_PADRAO = 'America/Sao_Paulo';
const HORA_CORTE_OPERACIONAL = 6;

const CICLO_ESCALAS: readonly TipoEscala[] = [
  TipoEscala.A,
  TipoEscala.A,
  TipoEscala.B,
  TipoEscala.B,
  TipoEscala.C,
  TipoEscala.C,
  TipoEscala.D,
  TipoEscala.D,
];

@Injectable()
export class GeradorEscalaService {
  private readonly dataReferencia: Date;

  constructor() {
    const referenciaEnv = process.env.ESCALA_DATA_INICIAL ?? '2026-01-01';
    const data = this.parseIsoUTC(referenciaEnv);
    if (!data) {
      throw new Error(
        `ESCALA_DATA_INICIAL inválida: "${referenciaEnv}". Use o formato YYYY-MM-DD.`,
      );
    }
    this.dataReferencia = data;
  }

  private calcularEscala(data: Date): {
    escala: TipoEscala;
    posicaoNoCiclo: number;
  } {
    const dias = Math.round(
      (data.getTime() - this.dataReferencia.getTime()) / MS_POR_DIA,
    );
    const indice = ((dias % TAMANHO_CICLO) + TAMANHO_CICLO) % TAMANHO_CICLO;
    return { escala: CICLO_ESCALAS[indice]!, posicaoNoCiclo: indice + 1 };
  }

  private formatarIso(data: Date): string {
    return data.toISOString().slice(0, 10);
  }

  private montarResultado(
    data: Date,
    escala: TipoEscala,
    posicaoNoCiclo: number,
  ): ResultadoEscala {
    if (!CICLO_ESCALAS.includes(escala)) {
      throw new Error(`Escala calculada inválida: ${String(escala)}`);
    }
    if (posicaoNoCiclo < 1 || posicaoNoCiclo > TAMANHO_CICLO) {
      throw new Error(`posicaoNoCiclo fora do ciclo: ${posicaoNoCiclo}`);
    }

    return {
      data: this.formatarIso(data),
      escala,
      posicaoNoCiclo,
      dataReferencia: this.formatarIso(this.dataReferencia),
    };
  }

  private hojeNoFuso(fuso: string): Date {
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    return this.parseIsoUTC(hoje)!;
  }

  private parseIsoUTC(valor: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    if (!match) return null;

    const [, ano, mes, dia] = match.map(Number);
    const data = new Date(Date.UTC(ano, mes - 1, dia));

    if (
      data.getUTCFullYear() !== ano ||
      data.getUTCMonth() !== mes - 1 ||
      data.getUTCDate() !== dia
    ) {
      return null;
    }
    return data;
  }

  async consultarEscala(dataIso?: string): Promise<ResultadoEscala> {
    let data: Date;

    if (dataIso === undefined) {
      data = this.hojeNoFuso(FUSO_PADRAO);
    } else {
      const parsed = this.parseIsoUTC(dataIso);
      if (!parsed) {
        throw new BadRequestException(
          'Parâmetro "data" deve estar no formato YYYY-MM-DD.',
        );
      }
      data = parsed;
    }

    const { escala, posicaoNoCiclo } = this.calcularEscala(data);
    return this.montarResultado(data, escala, posicaoNoCiclo);
  }

  private diaOperacional(referencia: Date): string {
    const deslocado = new Date(
      referencia.getTime() - HORA_CORTE_OPERACIONAL * 60 * 60 * 1000,
    );
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSO_PADRAO,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(deslocado);
  }

  async consultarEscalaOperacional(
    referencia: Date = new Date(),
  ): Promise<ResultadoEscala> {
    return this.consultarEscala(this.diaOperacional(referencia));
  }
}
