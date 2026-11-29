import { Expose, Transform, Type } from 'class-transformer';

export class ResponseEficienciaOperacionalOperadorDto {
  @Expose() id!: string;
  @Expose() nome!: string;
}

export class ResponseEficienciaOperacionalDto {
  @Expose() id!: string;
  @Expose() codigo!: number;
  @Expose() operadorId!: string;
  @Expose() dataRegistro!: Date;

  @Expose() eficProduzindo!: number | null;
  @Expose() eficFalha!: number | null;
  @Expose() eficParada!: number | null;
  @Expose() eficFalta!: number | null;
  @Expose() eficAtraso!: number | null;
  @Expose() eficAntecipado!: number | null;
  @Expose() eficSuspensao!: number | null;
  @Expose() eficAdvertencia!: number | null;
  @Expose() eficOrientacao!: number | null;
  @Expose() eficRecusado!: number | null;
  @Expose() eficAceito!: number | null;
  @Expose() eficErroFalha!: number | null;
  @Expose() eficTempoFalha!: number | null;
  @Expose() eficTempoAtividade!: number | null;
  @Expose() eficOcorCausaOperRes!: number | null;
  @Expose() eficOcorCausaMantRes!: number | null;
  @Expose() eficOcorCausaQualRes!: number | null;
  @Expose() eficOcorOper!: number | null;
  @Expose() eficOcorSup!: number | null;
  @Expose() eficOcorMan!: number | null;
  @Expose() eficCompOper!: number | null;
  @Expose() eficTempEmp!: number | null;

  @Expose()
  @Transform(({ value }) =>
    value === null || value === undefined ? null : Number(value),
  )
  eficTotal!: number | null;

  @Expose() statusDispFolg!: boolean;
  @Expose() status!: boolean;
}

export class ResponseEficienciaOperacionalRelacaoDto extends ResponseEficienciaOperacionalDto {
  @Expose()
  @Type(() => ResponseEficienciaOperacionalOperadorDto)
  operador!: ResponseEficienciaOperacionalOperadorDto;
}

export class ResponseEficienciaOperacionalPaginadaDto {
  @Expose()
  @Type(() => ResponseEficienciaOperacionalRelacaoDto)
  dados!: ResponseEficienciaOperacionalRelacaoDto[];

  @Expose() total!: number;
  @Expose() pagina!: number;
  @Expose() tamanho!: number;
}
