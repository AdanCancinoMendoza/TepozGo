import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DriverStatus } from '@prisma/client';
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RegisterDriverDto {
  @ApiProperty({ example: 'TX-042' })
  @IsString()
  @IsNotEmpty()
  taxiNumber!: string;

  @ApiProperty({ example: 'A-123-MOR' })
  @IsString()
  @IsNotEmpty()
  concessionPlate!: string;

  @ApiProperty({ example: 'Nissan Versa 2023 Blanco' })
  @IsString()
  @IsNotEmpty()
  vehicleModel!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  driverPhotoUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxiPhotoUrl?: string;
}

export class UpdateDriverStatusDto {
  @ApiProperty({ enum: DriverStatus })
  @IsEnum(DriverStatus)
  status!: DriverStatus;
}

export class DriverUploadUrlDto {
  @ApiProperty({ enum: ['driver-avatars', 'taxi-photos', 'driver-documents'] })
  @IsIn(['driver-avatars', 'taxi-photos', 'driver-documents'])
  bucket!: 'driver-avatars' | 'taxi-photos' | 'driver-documents';

  @ApiProperty({ example: 'foto-unidad.jpg' })
  @IsString()
  @IsNotEmpty()
  fileName!: string;
}
