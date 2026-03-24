import { IsString, IsNotEmpty, Matches, MaxLength } from 'class-validator';

export class SendCodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @Matches(/^[\d\s\-\+\(\)]+$/, { message: '手机号格式不正确' })
  phone: string;
}
