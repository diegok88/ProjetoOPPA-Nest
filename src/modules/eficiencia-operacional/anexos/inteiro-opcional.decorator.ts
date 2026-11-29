import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export function InteiroOpcional(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Type(() => Number),
    IsInt({ message: '$property deve ser um número inteiro.' }),
    Min(0, { message: '$property não pode ser negativo.' }),
  );
}
