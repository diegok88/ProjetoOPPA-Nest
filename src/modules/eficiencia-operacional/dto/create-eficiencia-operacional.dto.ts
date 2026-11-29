import { IsNotEmpty, IsUUID } from 'class-validator';
import { EficienciaOperacionalCamposDto } from './fields-eficiencia-operacional.dto';

export class CreateEficienciaOperacionalDto extends EficienciaOperacionalCamposDto {
  @IsUUID('all', { message: 'Operador id inválido.' })
  @IsNotEmpty({ message: 'O operador é um campo obrigatório.' })
  operadorId!: string;
}
