// Accessible names of the per-type icons (the type's name), pt-BR / English.
import tn from './i18n/catalog/navicons.ts';
import type { IconId } from './icons.ts';

export function iconLabel(id: IconId): string {
  return (tn.icon as Record<string, string>)[id];
}
