import { IsOptional, IsUUID } from 'class-validator';
import { EficienciaOperacionalCamposDto } from './fields-eficiencia-operacional.dto';

export class UpdateEficienciaOperacionalDto extends EficienciaOperacionalCamposDto {
  @IsOptional()
  @IsUUID('all', { message: 'Alocação id inválido.' })
  alocacaoId?: string;
}
