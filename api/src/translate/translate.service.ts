import { Injectable, BadRequestException } from '@nestjs/common';
import OpenAI from 'openai';

const LANGUAGE_NAMES: Record<string, string> = {
  zh: 'Simplified Chinese',
  en: 'English',
  yue: 'Cantonese',
  pa: 'Punjabi',
  ko: 'Korean',
  tl: 'Tagalog',
  vi: 'Vietnamese',
};

const SUPPORTED_LANGUAGES = Object.keys(LANGUAGE_NAMES);

@Injectable()
export class TranslateService {
  private client: OpenAI | null = null;

  private getClient(): OpenAI {
    if (!this.client) {
      const apiKey = process.env.DEEPSEEK_API_KEY;
      const baseURL = process.env.DEEPSEEK_BASE_URL;
      if (!apiKey || !baseURL) {
        throw new BadRequestException(
          'DEEPSEEK_API_KEY and DEEPSEEK_BASE_URL must be configured',
        );
      }
      this.client = new OpenAI({ apiKey, baseURL });
    }
    return this.client;
  }

  async translate(
    text: string,
    from: string,
    to: string,
  ): Promise<{ translation: string; from: string; to: string }> {
    if (!text || !from || !to) {
      throw new BadRequestException('text, from, and to are required');
    }

    if (!SUPPORTED_LANGUAGES.includes(from)) {
      throw new BadRequestException(
        `Unsupported source language: ${from}. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`,
      );
    }

    if (!SUPPORTED_LANGUAGES.includes(to)) {
      throw new BadRequestException(
        `Unsupported target language: ${to}. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`,
      );
    }

    const fromLanguage = LANGUAGE_NAMES[from];
    const toLanguage = LANGUAGE_NAMES[to];

    const client = this.getClient();

    const response = await client.chat.completions.create({
      model: 'deepseek-chat',
      messages: [
        {
          role: 'user',
          content: `Translate the following from ${fromLanguage} to ${toLanguage}. Return ONLY the translation, nothing else:\n\n${text}`,
        },
      ],
    });

    const translation =
      response.choices[0]?.message?.content?.trim() || '';

    return { translation, from, to };
  }
}
