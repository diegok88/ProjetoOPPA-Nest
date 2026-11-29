import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { InteiroOpcional } from '../anexos/inteiro-opcional.decorator';

export class EficienciaOperacionalCamposDto {
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'DataRegistro não está em formato de data válido!' })
  dataRegistro?: Date;

  @InteiroOpcional() eficProduzindo?: number;
  @InteiroOpcional() eficFalha?: number;
  @InteiroOpcional() eficParada?: number;
  @InteiroOpcional() eficFalta?: number;
  @InteiroOpcional() eficAtraso?: number;
  @InteiroOpcional() eficAntecipado?: number;
  @InteiroOpcional() eficSuspensao?: number;
  @InteiroOpcional() eficAdvertencia?: number;
  @InteiroOpcional() eficOrientacao?: number;
  @InteiroOpcional() eficRecusado?: number;
  @InteiroOpcional() eficAceito?: number;
  @InteiroOpcional() eficErroFalha?: number;
  @InteiroOpcional() eficTempoFalha?: number;
  @InteiroOpcional() eficTempoAtividade?: number;
  @InteiroOpcional() eficOcorCausaOperRes?: number;
  @InteiroOpcional() eficOcorCausaMantRes?: number;
  @InteiroOpcional() eficOcorCausaQualRes?: number;
  @InteiroOpcional() eficOcorOper?: number;
  @InteiroOpcional() eficOcorSup?: number;
  @InteiroOpcional() eficOcorMan?: number;
  @InteiroOpcional() eficCompOper?: number;
  @InteiroOpcional() eficTempEmp?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'EficTotal deve ter no máximo 2 casas decimais.' },
  )
  @Min(0, { message: 'EficTotal não pode ser negativo.' })
  @Max(999.99, { message: 'EficTotal excede o limite de Decimal(5,2).' })
  eficTotal?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'StatusDispFolg não é do tipo Boolean!' })
  statusDispFolg?: boolean;
}
