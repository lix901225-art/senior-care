import i18n from '../i18n';

/**
 * Get the localized title for an activity based on current language.
 * Falls back: specific language -> zh -> en (title)
 */
export function getLocalizedTitle(activity: {
  title: string;
  titleZh?: string | null;
  titleYue?: string | null;
  titlePa?: string | null;
  titleKo?: string | null;
  titleTl?: string | null;
  titleVi?: string | null;
}): { primary: string; secondary: string | null } {
  const lang = i18n.language;

  let primary: string;
  let secondary: string | null = null;

  switch (lang) {
    case 'zh':
      primary = activity.titleZh || activity.title;
      secondary = activity.titleZh ? activity.title : null;
      break;
    case 'yue':
      primary = activity.titleYue || activity.titleZh || activity.title;
      secondary = activity.title;
      break;
    case 'pa':
      primary = activity.titlePa || activity.title;
      secondary = activity.title !== primary ? activity.title : null;
      break;
    case 'ko':
      primary = activity.titleKo || activity.title;
      secondary = activity.title !== primary ? activity.title : null;
      break;
    case 'tl':
      primary = activity.titleTl || activity.title;
      secondary = activity.title !== primary ? activity.title : null;
      break;
    case 'vi':
      primary = activity.titleVi || activity.title;
      secondary = activity.title !== primary ? activity.title : null;
      break;
    default: // 'en'
      primary = activity.title;
      secondary = activity.titleZh || null;
      break;
  }

  return { primary, secondary };
}

// Same pattern for description
export function getLocalizedDescription(activity: {
  description?: string | null;
  descriptionZh?: string | null;
  descriptionYue?: string | null;
  descriptionPa?: string | null;
  descriptionKo?: string | null;
  descriptionTl?: string | null;
  descriptionVi?: string | null;
}): string | null {
  const lang = i18n.language;
  switch (lang) {
    case 'zh': return activity.descriptionZh || activity.description || null;
    case 'yue': return activity.descriptionYue || activity.descriptionZh || activity.description || null;
    case 'pa': return activity.descriptionPa || activity.description || null;
    case 'ko': return activity.descriptionKo || activity.description || null;
    case 'tl': return activity.descriptionTl || activity.description || null;
    case 'vi': return activity.descriptionVi || activity.description || null;
    default: return activity.description || null;
  }
}
