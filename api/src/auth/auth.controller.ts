import { Controller, Post, Get, Put, Body, Query } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { SendCodeDto } from './dto/send-code.dto.js';
import { VerifyCodeDto } from './dto/verify-code.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('send-code')
  sendCode(@Body() dto: SendCodeDto) {
    return this.authService.sendCode(dto.phone);
  }

  @Post('verify-code')
  verifyCode(@Body() dto: VerifyCodeDto) {
    return this.authService.verifyCode(dto.phone, dto.code);
  }

  @Get('me')
  getMe(@Query('token') token: string) {
    return this.authService.getMe(token);
  }

  @Put('me')
  updateMe(@Query('token') token: string, @Body() dto: UpdateUserDto) {
    return this.authService.updateMe(token, dto);
  }
}
