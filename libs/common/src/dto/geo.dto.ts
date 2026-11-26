import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsLatitude, IsLongitude, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class NearbyDriversQueryDto {
  @ApiProperty({ example: 18.9854 })
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -99.0933 })
  @Type(() => Number)
  @IsLongitude()
  lng!: number;

  @ApiPropertyOptional({ default: 4, minimum: 0.5, maximum: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(25)
  radiusKm?: number = 4;
}

export class EstimateFareQueryDto {
  @ApiProperty({ example: 18.9854 })
  @Type(() => Number)
  @IsLatitude()
  pickupLat!: number;

  @ApiProperty({ example: -99.0933 })
  @Type(() => Number)
  @IsLongitude()
  pickupLng!: number;

  @ApiProperty({ example: 18.9921 })
  @Type(() => Number)
  @IsLatitude()
  destLat!: number;

  @ApiProperty({ example: -99.1012 })
  @Type(() => Number)
  @IsLongitude()
  destLng!: number;
}

export class LocalityPlacesQueryDto {
  @ApiProperty({ example: 18.9854 })
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -99.0933 })
  @Type(() => Number)
  @IsLongitude()
  lng!: number;
}

export class DriverLocationUpdateDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lng!: number;

  @IsOptional()
  @IsNumber()
  bearing?: number = 0;

  @IsOptional()
  @IsNumber()
  speed?: number = 0;

  @IsOptional()
  rideId?: string | null;
}
