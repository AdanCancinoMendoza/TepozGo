import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, RideStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export class CreateRideDto {
  @ApiProperty({ example: 'Zócalo de Tepoztlán' })
  @IsString()
  @IsNotEmpty()
  pickupAddress!: string;

  @ApiPropertyOptional({ example: 'Frente a la fuente, camisa azul' })
  @IsOptional()
  @IsString()
  pickupReference?: string;

  @ApiProperty({ example: 18.9854 })
  @IsLatitude()
  pickupLat!: number;

  @ApiProperty({ example: -99.0933 })
  @IsLongitude()
  pickupLng!: number;

  @ApiPropertyOptional({ example: 'Amatlán de Quetzalcóatl' })
  @IsOptional()
  @IsString()
  destAddress?: string;

  @ApiPropertyOptional({ example: 18.9725 })
  @IsOptional()
  @IsLatitude()
  destLat?: number;

  @ApiPropertyOptional({ example: -99.0355 })
  @IsOptional()
  @IsLongitude()
  destLng?: number;

  @ApiPropertyOptional({ example: 70, description: 'Tarifa libre propuesta por el pasajero (si no se envía, se calcula referencia)' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  suggestedFareMxn?: number;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.CASH })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod = PaymentMethod.CASH;

  @ApiPropertyOptional({ example: 2, minimum: 1, maximum: 4, default: 1, description: 'Cantidad de pasajeros/asientos solicitados (1 a 4)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  passengerCount?: number = 1;
}

export class CreateRideOfferDto {
  @ApiProperty({ example: 75, description: 'Oferta libre del conductor en MXN (0 = atender Taxi Exprés sin precio previo)' })
  @IsNumber()
  @Min(0)
  offeredPriceMxn!: number;

  @ApiProperty({ example: 4 })
  @IsInt()
  @Min(1)
  @Max(60)
  etaMinutes!: number;

  @ApiPropertyOptional({ example: 'Voy saliendo del sitio centro' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateRideDestinationDto {
  @ApiProperty({ example: 'Barrio de Santo Domingo' })
  @IsString()
  @IsNotEmpty()
  destAddress!: string;

  @ApiProperty({ example: 18.9888 })
  @IsLatitude()
  destLat!: number;

  @ApiProperty({ example: -99.0991 })
  @IsLongitude()
  destLng!: number;
}

export class UpdateRideStatusDto {
  @ApiProperty({
    enum: [RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP, RideStatus.COMPLETED],
  })
  @IsEnum(RideStatus)
  status!: RideStatus;

  @ApiPropertyOptional({
    example: '4821',
    description: 'PIN de 4 dígitos requerido al pasar a IN_TRIP',
  })
  @IsOptional()
  @IsString()
  @Length(4, 4)
  pinCode?: string;
}

export class CancelRideDto {
  @ApiProperty({ example: 'El taxi tardó demasiado' })
  @IsString()
  @IsNotEmpty()
  cancelReason!: string;
}

export class RateRideDto {
  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  stars!: number;

  @ApiPropertyOptional({ example: ['Amable', 'Unidad limpia', 'Conducción segura'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ example: 'Excelente servicio' })
  @IsOptional()
  @IsString()
  comment?: string;
}
