import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class NearbySpotsQueryDto {
  @ApiProperty({ example: 18.9531 })
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -97.6612 })
  @Type(() => Number)
  @IsLongitude()
  lng!: number;

  @ApiPropertyOptional({ default: 4.5, minimum: 0.5, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(50)
  radiusKm?: number = 4.5;
}

export class RateSpotDto {
  @ApiProperty({ example: 'spot_123456', description: 'UUID de featured_spots o external_key OSM' })
  @IsString()
  @IsNotEmpty()
  spotKey!: string;

  @ApiPropertyOptional({ example: 'Palacio Municipal' })
  @IsOptional()
  @IsString()
  spotName?: string;

  @ApiPropertyOptional({ example: 'Quecholac' })
  @IsOptional()
  @IsString()
  municipality?: string;

  @ApiPropertyOptional({ example: 'Presidencia / Centro' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ example: 18.9531 })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({ example: -97.6612 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  stars!: number;

  @ApiPropertyOptional({ example: 'Muy bonito lugar' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

export class CreateFeaturedSpotDto {
  @ApiProperty({ example: 'Parroquia de Santa María Magdalena' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: 'Quecholac' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  municipality!: string;

  @ApiPropertyOptional({ example: 'Sitio Cultural', default: 'Destacado' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string = 'Destacado';

  @ApiPropertyOptional({ example: 'Templo histórico del centro' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: 'Av. Independencia #10' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  address?: string;

  @ApiProperty({ example: 18.9531 })
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -97.6612 })
  @Type(() => Number)
  @IsLongitude()
  lng!: number;
}

export class AdminListSpotsQueryDto {
  @ApiPropertyOptional({
    enum: ['PENDING_REVIEW', 'APPROVED', 'REJECTED'],
    default: 'PENDING_REVIEW',
  })
  @IsOptional()
  @IsIn(['PENDING_REVIEW', 'APPROVED', 'REJECTED'])
  status?: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
}

export class ReviewFeaturedSpotDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsIn(['APPROVED', 'REJECTED'])
  status!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ example: 'Ubicación verificada correctamente' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  rejectionReason?: string;
}
