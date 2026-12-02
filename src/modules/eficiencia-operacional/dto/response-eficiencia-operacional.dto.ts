import { Exclude, Expose, Transform, Type } from 'class-transformer';

const toNumber = ({ value }: { value: unknown }): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const toInt = ({ value }: { value: unknown }): number => {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export class ResponseEficienciaOperacionalOperadorDto {
  @Expose() id!: string;
  @Expose() nome!: string;
}

export class ResponseEficienciaOperacionalDto {
  @Expose() id!: string;
  @Expose() codigo!: number;

  @Expose() operadorId!: string | null;
  @Expose() alocacaoId!: string | null;

  @Expose() dataRegistro!: Date;
  @Expose() diaOperacional!: string | null;
  @Expose() turno!: string | null;

  @Expose() @Transform(toInt) qtdOcorrencia!: number | null;
  @Expose() @Transform(toInt) qtdFluxoOcorrencia!: number | null;

  /* jornada */
  @Expose() @Transform(toNumber) eficProduzindo!: number | null;
  @Expose() @Transform(toNumber) eficFalha!: number | null;
  @Expose() @Transform(toNumber) eficParada!: number | null;
  @Expose() @Transform(toNumber) eficConforme!: number | null;
  @Expose() @Transform(toNumber) eficFalta!: number | null;
  @Expose() @Transform(toNumber) eficAtraso!: number | null;
  @Expose() @Transform(toNumber) eficAntecipado!: number | null;

  /* penalidades */
  @Expose() @Transform(toNumber) eficSuspensao!: number | null;
  @Expose() @Transform(toNumber) eficAdvertencia!: number | null;
  @Expose() @Transform(toNumber) eficOrientacao!: number | null;

  /* alocação */
  @Expose() @Transform(toNumber) eficRecusado!: number | null;
  @Expose() @Transform(toNumber) eficAceito!: number | null;

  /* falhas */
  @Expose() @Transform(toNumber) eficErroFalha!: number | null;
  @Expose() @Transform(toNumber) eficTempoFalha!: number | null;
  @Expose() @Transform(toNumber) eficTempoAtividade!: number | null;

  /* ocorrências */
  @Expose() @Transform(toNumber) eficOcorCausaOperRes!: number | null;
  @Expose() @Transform(toNumber) eficOcorCausaMantRes!: number | null;
  @Expose() @Transform(toNumber) eficOcorCausaQualRes!: number | null;
  @Expose() @Transform(toNumber) eficOcorOper!: number | null;
  @Expose() @Transform(toNumber) eficOcorSup!: number | null;
  @Expose() @Transform(toNumber) eficOcorMan!: number | null;

  /* competência / tempo de empresa */
  @Expose() @Transform(toNumber) eficCompOper!: number | null;
  @Expose() @Transform(toNumber) eficTempEmp!: number | null;

  /* único Decimal do model */
  @Expose() @Transform(toNumber) eficTotal!: number | null;

  @Expose() statusDispFolg!: boolean;
  @Expose() status!: boolean;
}

export class ResponseEficienciaOperacionalRelacaoDto extends ResponseEficienciaOperacionalDto {
  @Expose()
  @Type(() => ResponseEficienciaOperacionalOperadorDto)
  operador?: ResponseEficienciaOperacionalOperadorDto | null;
}

export class ResponseEficienciaOperacionalPaginadaDto {
  @Expose()
  @Type(() => ResponseEficienciaOperacionalRelacaoDto)
  dados!: ResponseEficienciaOperacionalRelacaoDto[];

  @Expose() @Transform(toInt) total!: number;
  @Expose() @Transform(toInt) pagina!: number;
  @Expose() @Transform(toInt) tamanho!: number;
}

export class ResponsePeriodoConsolidadoDto {
  @Expose() inicio!: string;
  @Expose() fim!: string;
  @Expose() rotulo!: string;
}

export class ResponseEficienciaConsolidadaDto {
  @Expose() operadorId!: string;

  @Expose()
  @Type(() => ResponsePeriodoConsolidadoDto)
  periodo!: ResponsePeriodoConsolidadoDto;

  /* contagens */
  @Expose() @Transform(toInt) qtdRegistros!: number;
  @Expose() @Transform(toInt) qtdDias!: number;
  @Expose() @Transform(toInt) qtdOcorrencia!: number;
  @Expose() @Transform(toInt) qtdFluxoOcorrencia!: number;

  /* jornada */
  @Expose() @Transform(toNumber) eficConforme!: number;
  @Expose() @Transform(toNumber) eficFalta!: number;
  @Expose() @Transform(toNumber) eficAtraso!: number;
  @Expose() @Transform(toNumber) eficAntecipado!: number;

  /* penalidades */
  @Expose() @Transform(toNumber) eficSuspensao!: number;
  @Expose() @Transform(toNumber) eficAdvertencia!: number;
  @Expose() @Transform(toNumber) eficOrientacao!: number;

  /* alocação */
  @Expose() @Transform(toNumber) eficRecusado!: number;
  @Expose() @Transform(toNumber) eficAceito!: number;

  /* ocorrências */
  @Expose() @Transform(toNumber) eficOcorCausaOperRes!: number;
  @Expose() @Transform(toNumber) eficOcorCausaMantRes!: number;
  @Expose() @Transform(toNumber) eficOcorCausaQualRes!: number;
  @Expose() @Transform(toNumber) eficOcorOper!: number;
  @Expose() @Transform(toNumber) eficOcorSup!: number;
  @Expose() @Transform(toNumber) eficOcorMan!: number;

  @Expose() @Transform(toNumber) eficErroFalha!: number;
  @Expose() @Transform(toNumber) eficAcertoFalha!: number;

  /* médias */
  @Expose() @Transform(toNumber) eficTempoFalha!: number;
  @Expose() @Transform(toNumber) eficTempoAtividade!: number;
  @Expose() @Transform(toNumber) eficProduzindo!: number;
  @Expose() @Transform(toNumber) eficFalha!: number;
  @Expose() @Transform(toNumber) eficParada!: number;

  /* somas de estado */
  @Expose() @Transform(toNumber) eficProduzindoTotal!: number;
  @Expose() @Transform(toNumber) eficFalhaTotal!: number;
  @Expose() @Transform(toNumber) eficParadaTotal!: number;

  /* último registro */
  @Expose() @Transform(toNumber) eficCompOper!: number;
  @Expose() @Transform(toNumber) eficTempEmp!: number;

  /* total */
  @Expose() @Transform(toNumber) eficTotalSoma!: number;
  @Expose() @Transform(toNumber) eficTotalMedia!: number;
}

export class ResponseEficienciaOperadorResumoDto {
  @Expose() operadorId!: string;
  @Expose() nome!: string | null;
  @Expose() @Transform(toNumber) cracha!: number | null;

  @Expose() @Transform(toInt) qtdRegistros!: number;
  @Expose() @Transform(toInt) qtdDias!: number;

  @Expose() @Transform(toNumber) eficFalta!: number;
  @Expose() @Transform(toNumber) eficAtraso!: number;

  @Expose() @Transform(toNumber) eficTotalSoma!: number;
  @Expose() @Transform(toNumber) eficTotalMedia!: number;
}

export class ResponseEficienciaGestorTotalDto extends ResponseEficienciaConsolidadaDto {
  @Expose() gestorId!: string;

  @Expose() @Transform(toInt) qtdOperadores!: number;
  @Expose() @Transform(toInt) qtdOperadoresComRegistro!: number;

  @Exclude()
  declare operadorId: string;
}

export class ResponseEficienciaOperadorConsolidadaDto extends ResponseEficienciaConsolidadaDto {
  @Expose() nome!: string | null;
  @Expose() @Transform(toNumber) cracha!: number | null;

  @Exclude()
  declare periodo: ResponsePeriodoConsolidadoDto;
}

export class ResponseEficienciaGestorConsolidadaDto {
  @Expose() gestorId!: string;

  @Expose()
  @Type(() => ResponsePeriodoConsolidadoDto)
  periodo!: ResponsePeriodoConsolidadoDto;

  @Expose() @Transform(toInt) qtdOperadores!: number;

  @Expose()
  @Type(() => ResponseEficienciaOperadorConsolidadaDto)
  operadores!: ResponseEficienciaOperadorConsolidadaDto[];

  @Expose()
  @Type(() => ResponseEficienciaConsolidadaDto)
  total!: ResponseEficienciaConsolidadaDto;
}
