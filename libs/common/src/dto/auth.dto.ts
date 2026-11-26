import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class GoogleLoginDto {
  @ApiProperty({ description: 'idToken de Google Sign-In' })
  @IsString()
  @IsNotEmpty()
  idToken!: string;
}

export class SendOtpDto {
  @ApiProperty({ example: '+527771234567' })
  @IsString()
  @IsNotEmpty()
  phone!: string;
}

export class VerifyOtpDto {
  @ApiProperty({ example: '+527771234567' })
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(4, 8)
  code!: string;
}

export class RegisterUserDto {
  @ApiProperty({ example: 'Juan Pérez' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiPropertyOptional({ example: 'juan@ejemplo.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+527771234567' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty({ description: 'Confirmación obligatoria de mayoría de edad (+18)' })
  @IsBoolean()
  isAdult!: boolean;

  @ApiProperty({ example: '1.0.0', description: 'Versión de términos y políticas aceptada' })
  @IsString()
  @IsNotEmpty()
  policyVersion!: string;

  @ApiPropertyOptional({ example: 'Tepoztlán Centro' })
  @IsOptional()
  @IsString()
  residency?: string;

  @ApiPropertyOptional({ example: '+527779876543' })
  @IsOptional()
  @IsString()
  emergencyContact?: string;
}

export class LoginUserDto {
  @ApiProperty({ description: 'Email o teléfono registrado' })
  @IsString()
  @IsNotEmpty()
  identifier!: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class LogoutDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  residency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  emergencyContact?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  avatarUrl?: string;
}

export class SavedPlaceItemDto {
  @ApiProperty({ example: 'home', description: 'Clave única por usuario (home, work, etc.)' })
  @IsString()
  @IsNotEmpty()
  key!: string;

  @ApiProperty({ example: 'Casa' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiProperty({ example: 'Av. Revolución 1910 #45, Tepoztlán' })
  @IsString()
  @IsNotEmpty()
  address!: string;

  @ApiProperty({ example: 18.9854 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: -99.0933 })
  @IsLongitude()
  lng!: number;
}

export class UpsertPlacesDto {
  @ApiProperty({ type: [SavedPlaceItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SavedPlaceItemDto)
  places!: SavedPlaceItemDto[];
}

export class SaveFcmTokenDto {
  @ApiProperty({ description: 'Token de Firebase Cloud Messaging del dispositivo' })
  @IsString()
  @IsNotEmpty()
  fcmToken!: string;
}
