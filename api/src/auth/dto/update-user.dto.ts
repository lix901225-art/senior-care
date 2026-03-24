import { IsString, IsOptional, IsNumber, IsEnum, IsBoolean, MaxLength, Matches, Min, Max } from 'class-validator';
import { Region } from '@prisma/client';

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  @MaxLength(10)
  language?: string;

  @IsEnum(Region)
  @IsOptional()
  region?: Region;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  homeAddress?: string;

  @IsNumber()
  @IsOptional()
  @Min(-90)
  @Max(90)
  homeLatitude?: number;

  @IsNumber()
  @IsOptional()
  @Min(-180)
  @Max(180)
  homeLongitude?: number;

  @IsString()
  @IsOptional()
  @MaxLength(30)
  nickname?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  @Matches(/^[\d\s\-\+\(\)]*$/, { message: '紧急联系电话格式不正确' })
  emergencyPhone?: string;

  @IsString()
  @IsOptional()
  @MaxLength(30)
  emergencyName?: string;

  @IsBoolean()
  @IsOptional()
  safetyAlertEnabled?: boolean;
}
