import { IsString, IsOptional, IsNumber, IsEnum, IsBoolean } from 'class-validator';
import { Region } from '@prisma/client';

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  language?: string;

  @IsEnum(Region)
  @IsOptional()
  region?: Region;

  @IsString()
  @IsOptional()
  homeAddress?: string;

  @IsNumber()
  @IsOptional()
  homeLatitude?: number;

  @IsNumber()
  @IsOptional()
  homeLongitude?: number;

  @IsString()
  @IsOptional()
  nickname?: string;

  @IsString()
  @IsOptional()
  emergencyPhone?: string;

  @IsString()
  @IsOptional()
  emergencyName?: string;

  @IsBoolean()
  @IsOptional()
  safetyAlertEnabled?: boolean;
}
