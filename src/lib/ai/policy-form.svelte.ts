// Book settings → IA: the book's AI policy (docs/SPEC-AI.md §4.1).
// Every member reads it; only `vault.manage` changes it (the server
// enforces that and that the caller is a session; this gate is UX).

import type { ApiClient } from '../api.ts';
import { ApiError } from '../types.ts';
import { aiShell, type AIPolicy, type AIPolicyView } from '../ai-shell.svelte.ts';
import { getPolicy, setPolicy } from './api.ts';
import ta from '../i18n/catalog/ai.ts';

/** `default` = no stored policy (personal: allowed; shared: off). */
export type PolicyChoice = AIPolicy | 'default';

const choice = (value: PolicyChoice) => ({
  value,
  get label() { return ta.policy[value]; },
  get desc() { return ta.policyDesc[value]; },
});
export const POLICY_CHOICES: Array<{ value: PolicyChoice; label: string; desc: string }> = [
  choice('default'),
  choice('off'),
  choice('read'),
  choice('allowed'),
];

export class PolicyForm {
  view = $state<AIPolicyView | null>(null);
  loading = $state(false);
  saving = $state(false);
  error = $state<string | null>(null);
  /** The server has no AI layer (404). */
  unavailable = $state(false);

  constructor(
    private readonly vaultID: string,
    private readonly client: ApiClient | null,
    private readonly canManage: () => boolean,
  ) {}

  get choice(): PolicyChoice {
    return this.view?.policy ?? 'default';
  }

  async load(): Promise<void> {
    if (!this.client) {
      this.error = ta.errors.noAccountForBook;
      return;
    }
    this.loading = true;
    this.error = null;
    try {
      this.view = await getPolicy(this.client, this.vaultID);
      aiShell.setPolicy(this.vaultID, this.view);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) this.unavailable = true;
      else this.error = describe(e);
    } finally {
      this.loading = false;
    }
  }

  /** PUT the policy; refused locally without `vault.manage`. */
  async set(choice: PolicyChoice): Promise<boolean> {
    if (!this.client || !this.canManage() || this.saving) return false;
    if (choice === this.choice) return true;
    this.saving = true;
    this.error = null;
    try {
      this.view = await setPolicy(this.client, this.vaultID, choice === 'default' ? null : choice);
      aiShell.setPolicy(this.vaultID, this.view);
      return true;
    } catch (e) {
      this.error = describe(e);
      return false;
    } finally {
      this.saving = false;
    }
  }
}

function describe(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return ta.errors.policyAdminOnly;
    if (e.status === 0) return ta.errors.offline;
    return e.detail ?? e.code;
  }
  return ta.errors.policyLoad;
}
