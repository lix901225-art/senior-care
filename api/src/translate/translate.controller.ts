import { Controller, Post, Body } from '@nestjs/common';
import { TranslateService } from './translate.service.js';

@Controller('translate')
export class TranslateController {
  constructor(private readonly translateService: TranslateService) {}

  @Post()
  async translate(
    @Body() body: { text: string; from: string; to: string },
  ) {
    return this.translateService.translate(body.text, body.from, body.to);
  }
}
