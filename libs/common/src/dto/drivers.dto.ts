import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DriverStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class RegisterDriverDto {
  @ApiProperty({ example: 'Unidad #089' })
  @IsString()
  @IsNotEmpty()
  taxiNumber!: string;

  @ApiProperty({ example: 'TX-PUE-3174' })
  @IsString()
  @IsNotEmpty()
  concessionPlate!: string;

  @ApiProperty({ example: 'Chevrolet Aveo 2024' })
  @IsString()
  @IsNotEmpty()
  vehicleModel!: string;

  @ApiPropertyOptional({ example: 'Blanco con amarillo' })
  @IsOptional()
  @IsString()
  vehicleColor?: string;

  @ApiPropertyOptional({ example: 'LIC-MOR-99281' })
  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  driverPhotoUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxiPhotoUrl?: string;

  @ApiPropertyOptional({ example: 'uuid-de-la-zona' })
  @IsOptional()
  @IsString()
  zoneId?: string;

  @ApiPropertyOptional({ example: 'Quecholac' })
  @IsOptional()
  @IsString()
  homeLocality?: string;
}

export class RegisterDriverAccountDto extends RegisterDriverDto {
  @ApiProperty({ example: 'Carlos Ramírez' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional({ example: 'carlos@tepozgo.app' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+522223914508' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isAdult?: boolean = true;

  @ApiPropertyOptional({ example: '1.0.0' })
  @IsOptional()
  @IsString()
  policyVersion?: string = '1.0.0';
}

export class UpdateDriverStatusDto {
  @ApiProperty({ enum: DriverStatus })
  @IsEnum(DriverStatus)
  status!: DriverStatus;
}

export class UpdateDriverOnlineStatusDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  isOnline!: boolean;

  @ApiPropertyOptional({ example: 19.0414 })
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({ example: -98.2063 })
  @IsOptional()
  @IsLongitude()
  lng?: number;

  @ApiPropertyOptional({ example: 0.0 })
  @IsOptional()
  @IsNumber()
  bearing?: number;
}

export class DriverRestLocationDto {
  @ApiProperty({ example: 19.0414 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -98.2063 })
  @IsLongitude()
  lng!: number;

  @ApiPropertyOptional({ example: 145.0 })
  @IsOptional()
  @IsNumber()
  bearing?: number = 0;

  @ApiPropertyOptional({ example: 25.0 })
  @IsOptional()
  @IsNumber()
  speed?: number = 0;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rideId?: string | null;
}

export class NearbyRidesQueryDto {
  @ApiProperty({ example: 19.0414 })
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -98.2063 })
  @Type(() => Number)
  @IsLongitude()
  lng!: number;

  @ApiPropertyOptional({ default: 5, minimum: 0.5, maximum: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(25)
  radiusKm?: number = 5;
}

export class StartRideDto {
  @ApiProperty({ example: '4821', description: 'PIN de abordaje de 4 dígitos del pasajero' })
  @IsString()
  @Length(4, 4)
  pinCode!: string;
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

export class DriverTopUpDto {
  @ApiProperty({ example: 100, minimum: 10, maximum: 5000 })
  @Type(() => Number)
  @IsNumber()
  @Min(10)
  @Max(5000)
  amountMxn!: number;

  @ApiPropertyOptional({ enum: ['SPEI', 'PAYMENT_LINK', 'ADMIN_VALIDATION', 'CASH'] })
  @IsOptional()
  @IsIn(['SPEI', 'PAYMENT_LINK', 'ADMIN_VALIDATION', 'CASH'])
  method?: 'SPEI' | 'PAYMENT_LINK' | 'ADMIN_VALIDATION' | 'CASH' = 'SPEI';
}

export class DriverPaginationQueryDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  offset?: number = 0;
}

export class UpdateDriverDocumentsDto {
  @ApiPropertyOptional({ example: 'Unidad #142' })
  @IsOptional()
  @IsString()
  taxiNumber?: string;

  @ApiPropertyOptional({ example: 'TX-PUE-4829' })
  @IsOptional()
  @IsString()
  concessionPlate?: string;

  @ApiPropertyOptional({ example: 'Nissan Versa 2021' })
  @IsOptional()
  @IsString()
  vehicleModel?: string;

  @ApiPropertyOptional({ example: 'Amarillo' })
  @IsOptional()
  @IsString()
  vehicleColor?: string;

  @ApiPropertyOptional({ example: 'PUE-M-249153' })
  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  driverPhotoUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxiPhotoUrl?: string;

  @ApiPropertyOptional({ example: 'uuid-de-la-zona' })
  @IsOptional()
  @IsString()
  zoneId?: string;

  @ApiPropertyOptional({ example: 'Quecholac' })
  @IsOptional()
  @IsString()
  homeLocality?: string;
}

export class UpdateDriverPhotosDto {
  @ApiPropertyOptional({
    description: 'Nueva foto del operador (Data-URI JPEG compacta o URL). Reemplaza y elimina la anterior.',
  })
  @IsOptional()
  @IsString()
  driverPhotoUrl?: string;

  @ApiPropertyOptional({
    description: 'Nueva foto de la unidad/taxi (Data-URI JPEG compacta o URL). Reemplaza y elimina la anterior.',
  })
  @IsOptional()
  @IsString()
  taxiPhotoUrl?: string;
}

export class UpdateDriverRatesDto {
  @ApiProperty({ example: 35, minimum: 10, maximum: 500, description: 'Tarifa base o banderazo en MXN' })
  @Type(() => Number)
  @IsNumber()
  @Min(10)
  @Max(500)
  baseFareMxn!: number;

  @ApiProperty({ enum: ['KM', 'BLOCKS'], example: 'KM', description: 'Cobro por kilómetros (KM) o por cuadras (BLOCKS)' })
  @IsIn(['KM', 'BLOCKS'])
  rateUnit!: 'KM' | 'BLOCKS';

  @ApiProperty({ example: 12, minimum: 1, maximum: 200, description: 'Precio por kilómetro o por cuadra en MXN' })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(200)
  pricePerUnitMxn!: number;

  @ApiPropertyOptional({ example: 10, minimum: 0, maximum: 100, default: 0, description: 'Cargo extra opcional por acompañante adicional en MXN' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  extraPassengerFeeMxn?: number = 0;
}
