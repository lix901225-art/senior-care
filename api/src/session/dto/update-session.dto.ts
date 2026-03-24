import { IsOptional, IsString, IsNumber, IsBoolean, IsArray } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateSessionDto {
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

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  maxWalkMinutes?: number;

  @IsOptional()
  @IsBoolean()
  needsWheelchair?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  preferredRegions?: string[];
}
