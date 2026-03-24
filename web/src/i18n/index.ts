import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zh from './zh.json';
import en from './en.json';
import yue from './yue.json';
import pa from './pa.json';
import tl from './tl.json';

i18n.use(initReactI18next).init({
  resources: {
    zh: { translation: zh },
    en: { translation: en },
    yue: { translation: yue },
    pa: { translation: pa },
    tl: { translation: tl },
  },
  lng: 'zh',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
