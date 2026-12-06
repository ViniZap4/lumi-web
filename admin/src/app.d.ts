import type { Bundle } from '#lib/i18n/index.ts';
import type { Locale } from '#lib/i18n/locale.ts';
import type { PanelSession } from '#lib/server/sessions.ts';

declare global {
	namespace App {
		interface Locals {
			session: PanelSession | null;
			/** The request's language and its catalogs (cookie, then Accept-Language). */
			locale: Locale;
			t: Bundle;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
