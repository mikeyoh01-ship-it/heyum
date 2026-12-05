import ko from '../../messages/ko.json';
import en from '../../messages/en.json';
import type { Locale } from './locale';

export type Messages = typeof ko;

export function getMessages(locale: Locale): Messages {
  return locale === 'en' ? en : ko;
}
