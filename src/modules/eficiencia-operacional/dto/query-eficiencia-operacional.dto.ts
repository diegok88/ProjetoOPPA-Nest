import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  fimDoDiaBrasilia,
  inicioDoDiaBrasilia,
} from '@/utils/data-brasilia.util';
import {
  type ConsultaEficienciaOperacional,
  CONSULTAS,
  DESVIOS,
  type RecorteEficienciaOperacional,
} from '../entities/query-eficiencia-operacional.const';

export class QueryEficienciaOperacionalFilterDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Código deve ser um número inteiro.' })
  @Min(1, { message: 'Código deve ser maior que zero.' })
  codigo?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Operador id inválido.' })
  operadorId?: string;

  /** Lista de operadores separada por vírgula: a,b,c */
  @IsOptional()
  @Transform(({ value }) => {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id.length > 0);
    }
    return value;
  })
  @IsArray({ message: 'OperadorIds deve ser uma lista de ids.' })
  @ArrayNotEmpty({ message: 'OperadorIds não pode ser vazio.' })
  @IsUUID('all', { each: true, message: 'OperadorIds contém id inválido.' })
  operadorIds?: string[];

  /**
   * Intervalo de diaOperacional (coluna String YYYY-MM-DD).
   * Não confundir com dataInicial/dataFinal, que filtram dataRegistro.
   */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'DiaOperacionalInicio deve estar no formato YYYY-MM-DD.',
  })
  diaOperacionalInicio?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'DiaOperacionalFim deve estar no formato YYYY-MM-DD.',
  })
  diaOperacionalFim?: string;

  @IsOptional()
  @Transform(({ value }) => inicioDoDiaBrasilia(value))
  @IsDate({ message: 'DataInicial não está em formato de data válido!' })
  dataInicial?: Date;

  @IsOptional()
  @Transform(({ value }) => fimDoDiaBrasilia(value))
  @IsDate({ message: 'DataFinal não está em formato de data válido!' })
  dataFinal?: Date;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'StatusDispFolg não é do tipo Boolean!' })
  statusDispFolg?: boolean;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'Status não é do tipo Boolean!' })
  status?: boolean;

  @IsOptional()
  @IsIn(Object.keys(CONSULTAS), { message: 'Consulta não reconhecida.' })
  consulta?: ConsultaEficienciaOperacional;

  @IsOptional()
  @IsIn(Object.keys(DESVIOS), { message: 'Desvio não reconhecida.' })
  desvios?: RecorteEficienciaOperacional;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Página deve ser um número inteiro.' })
  @Min(1, { message: 'Página deve ser maior que zero.' })
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Tamanho deve ser um número inteiro.' })
  @Min(1)
  @Max(500, { message: 'Tamanho máximo é 500.' })
  size?: number = 10;
}
