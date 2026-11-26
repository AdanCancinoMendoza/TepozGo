import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class SendChatMessageDto {
  @ApiProperty({ example: 'Ya estoy afuera en la esquina' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}

export class CreateSosDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  rideId?: string;

  @ApiProperty({ example: 18.9854 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -99.0933 })
  @IsLongitude()
  lng!: number;

  @ApiPropertyOptional({ example: 'Emergencia durante el trayecto' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class CreateSafetyReportDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  rideId?: string;

  @ApiProperty({ example: 'LOST_ITEM', description: 'LOST_ITEM, OVERCHARGE, BEHAVIOR, INCIDENT, etc.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  type!: string;

  @ApiProperty({ example: 'Olvidé mi mochila negra en el asiento trasero' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLongitude()
  lng?: number;
}
