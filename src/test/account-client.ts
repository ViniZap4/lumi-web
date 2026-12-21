// A session talks to its own account's client (lib/editor-boot.ts), not to
// the module helpers of api.ts. View tests mock those helpers: this sends the
// account client's note calls to the same mocks.
import type * as Api from '../lib/api.ts';
import type { ApiClient } from '../lib/api.ts';

const CALLS = ['createNoteWsTicket', 'getNoteSnapshot', 'getNoteStateVector', 'getNote'] as const;

export function useApiMocks(client: ApiClient, api: typeof Api): void {
  for (const name of CALLS) {
    const mock = api[name] as unknown as { mock?: unknown } & ((...a: unknown[]) => unknown);
    if (mock.mock) (client as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => mock(...a);
  }
}
