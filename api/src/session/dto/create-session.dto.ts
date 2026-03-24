import { IsOptional, IsString, IsNumber } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateSessionDto {
  @IsOptional()
  @IsString()
  homeAddress?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  homeLatitude?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  homeLongitude?: number;

  @IsOptional()
  @IsString()
  homeRegion?: string;

  @IsOptional()
  @IsString()
  language?: string;
}
