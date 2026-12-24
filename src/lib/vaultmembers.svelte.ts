// Members / roles / invites store for the currently-selected vault.
// One store object holds all three because they're always loaded
// together (the settings modal shows them side by side) and
// mutations on one often affect another's view (creating an invite,
// changing a role, etc.).
//
// Pattern matches notes.svelte.ts: a single openVault(id) entry
// point hydrates everything; subsequent mutations update local lists
// optimistically AND reload only on errors that need it. Errors
// bubble through `lastError`, the modal renders them inline.

import tm from './i18n/catalog/members.ts';
import { fmt } from './i18n/core.svelte.ts';
import { errorMessage } from './error-message.ts';
import {
  ApiError,
  type RemoteMember,
  type RemoteRole,
  type Invite,
  type InviteCreated,
} from './types.ts';
import * as api from './api.ts';
import { hasCapability } from './capabilities.ts';

// Re-export so callers can import the shape from one place.
export type CreateInviteInput = api.CreateInviteInput;
export type CreateRoleInput = api.CreateRoleInput;
export type UpdateRoleInput = api.UpdateRoleInput;

class VaultMembersStore {
  vaultID = $state<string | null>(null);
  members = $state<RemoteMember[]>([]);
  roles = $state<RemoteRole[]>([]);
  invites = $state<Invite[]>([]);

  loading = $state(false);
  lastError = $state<string | null>(null);

  /** Vault the lists belong to: null until its answer is in, and after a
   *  failed one. Rows, actions and gates wait for it to be their book. */
  loadedVaultID = $state<string | null>(null);
  /** Monotonic ticket; responses from an older ticket are dropped. */
  private seq = 0;
  /** One per book opened: a late answer checks it before touching the lists. */
  private stay = 0;

  /** Hydrate everything for the given vault. Idempotent for repeat
   *  ids; calling with `null` clears state (e.g. when modal closes). */
  async openVault(id: string | null, again = false): Promise<void> {
    if (id == null) {
      this.clear();
      return;
    }
    // "Loaded" is tracked explicitly: a vault with zero rows is just
    // as loaded as one with many (checking `list.length > 0` refetched
    // empty vaults on every open).
    if (!again && this.vaultID === id && (this.loadedVaultID === id || this.loading)) {
      // Already loaded / loading; the caller can refresh() for fresh data.
      return;
    }
    const seq = ++this.seq;
    // The lists of another book never show, or act, under this one.
    if (this.vaultID !== id) this.empty();
    this.vaultID = id;
    this.loading = true;
    this.lastError = null;
    try {
      const [members, roles, invites] = await Promise.all([
        api.listVaultMembers(id),
        api.listVaultRoles(id),
        api.listVaultInvites(id).catch((e) => {
          // Listing invites requires `vault.member.invite` capability.
          // A non-admin opening Settings shouldn't see an error toast
          // for a list they're not entitled to read — they just see
          // an empty Invites tab.
          if (e instanceof ApiError && e.code === 'capability_missing') {
            return [];
          }
          throw e;
        }),
      ]);
      if (seq !== this.seq) return; // superseded by a newer open/clear
      this.members = members;
      this.roles = roles;
      this.invites = invites;
      this.loadedVaultID = id;
    } catch (e) {
      if (seq !== this.seq) return;
      this.empty();
      this.lastError = describeError(e);
    } finally {
      if (seq === this.seq) this.loading = false;
    }
  }

  async refresh(): Promise<void> {
    if (!this.vaultID) return;
    await this.openVault(this.vaultID, true);
  }

  private empty(): void {
    this.stay++;
    this.loadedVaultID = null;
    this.members = [];
    this.roles = [];
    this.invites = [];
  }

  /** Goes up with every change: a list asked for before it is out of date. */
  private asks = 0;

  /** The lists again, in place: nothing goes blank, and nobody waits. What
   *  can't be read stays as it is. */
  async reread(): Promise<void> {
    const id = this.vaultID;
    if (!id) return;
    const here = this.here();
    const { asks, seq } = this;
    const [members, roles, invites] = await Promise.all([api.listVaultMembers(id).catch(() => null), api.listVaultRoles(id).catch(() => null), api.listVaultInvites(id).catch(() => null)]);
    if (!here() || asks !== this.asks || seq !== this.seq) return;
    if (members) this.members = members;
    if (roles) this.roles = roles;
    if (invites) this.invites = invites;
  }

  /** Without an answer it may have been done: the lists say. */
  private failed(e: unknown): void {
    if (api.isNoAnswer(e)) void this.reread();
    else this.lastError = describeError(e);
  }

  /** Whether the book open now is still the one open when this was asked. */
  private here(): () => boolean {
    this.asks++;
    const at = this.stay;
    return () => at === this.stay;
  }

  clear(): void {
    this.seq++; // invalidate any in-flight hydration
    this.loading = false;
    this.vaultID = null;
    this.empty();
    this.lastError = null;
  }

  // ---- mutations ----------------------------------------------------------

  /** Returns the slice of capabilities for the given user in this
   *  vault, used to pre-gate UI affordances. Returns [] when the user
   *  is not a member (e.g. before the list is loaded). */
  capabilitiesOf(userID: string | undefined | null): string[] {
    if (!userID) return [];
    return this.members.find((m) => m.user_id === userID)?.capabilities ?? [];
  }

  /** Wildcard-aware capability check for a given user. Use this rather
   *  than `capabilitiesOf(x).includes(needed)` — the server's
   *  CapabilitySet treats `*` and `prefix.*` as wildcards, so a raw
   *  includes() would deny admins (whose role carries `*`) every
   *  affordance. See lib/capabilities.ts. */
  userHasCapability(userID: string | undefined | null, needed: string): boolean {
    return hasCapability(this.capabilitiesOf(userID), needed);
  }

  async changeRole(userID: string, roleID: string): Promise<void> {
    if (!this.vaultID) return;
    const here = this.here();
    const prev = this.members;
    // Optimistic update — find the new role name + caps for display.
    const newRole = this.roles.find((r) => r.id === roleID);
    if (!newRole) return; // unknown role, no-op
    this.members = this.members.map((m) =>
      m.user_id === userID
        ? { ...m, role_id: roleID, role_name: newRole.name, capabilities: newRole.capabilities }
        : m,
    );
    try {
      await api.updateMemberRole(this.vaultID, userID, roleID);
    } catch (e) {
      if (here()) {
        this.members = prev;
        this.failed(e);
      }
      throw e;
    }
  }

  async removeMember(userID: string): Promise<void> {
    if (!this.vaultID) return;
    const here = this.here();
    const prev = this.members;
    this.members = this.members.filter((m) => m.user_id !== userID);
    try {
      await api.removeMember(this.vaultID, userID);
    } catch (e) {
      if (here()) {
        this.members = prev;
        this.failed(e);
      }
      throw e;
    }
  }

  async createInvite(input: CreateInviteInput): Promise<InviteCreated> {
    if (!this.vaultID) throw new Error('no vault selected');
    const here = this.here();
    try {
      const created = await api.createInvite(this.vaultID, input);
      // Reload the invite list so the new row appears with the full
      // server shape (the create response is leaner than the list row).
      if (here()) await this.reloadInvites();
      return created;
    } catch (e) {
      if (here()) this.lastError = describeError(e);
      throw e;
    }
  }

  async revokeInvite(token: string): Promise<void> {
    if (!this.vaultID) return;
    const here = this.here();
    const prev = this.invites;
    // Optimistic: stamp revoked_at on the local row so the UI's
    // "Revoked" badge appears immediately.
    const now = new Date().toISOString();
    this.invites = this.invites.map((i) =>
      i.token === token ? { ...i, revoked_at: now } : i,
    );
    try {
      await api.revokeInvite(this.vaultID, token);
    } catch (e) {
      if (here()) {
        this.invites = prev;
        this.failed(e);
      }
      throw e;
    }
  }

  private async reloadInvites(): Promise<void> {
    const id = this.vaultID;
    if (!id) return;
    const here = this.here();
    try {
      const invites = await api.listVaultInvites(id);
      if (here()) this.invites = invites;
    } catch {
      // already toasted by the caller; ignore on background refresh
    }
  }

  // ---- role mutations -----------------------------------------------------

  async createRole(input: CreateRoleInput): Promise<RemoteRole> {
    if (!this.vaultID) throw new Error('no vault selected');
    const here = this.here();
    try {
      const role = await api.createRole(this.vaultID, input);
      if (here()) this.roles = [...this.roles, role];
      return role;
    } catch (e) {
      if (here()) this.lastError = describeError(e);
      throw e;
    }
  }

  async updateRole(roleID: string, input: UpdateRoleInput): Promise<RemoteRole> {
    if (!this.vaultID) throw new Error('no vault selected');
    const here = this.here();
    const prev = this.roles;
    // Optimistic merge so the form feels instant. Seed roles are
    // guarded by the server anyway; the modal hides edit affordances
    // for them so this branch only fires on custom roles.
    this.roles = this.roles.map((r) =>
      r.id === roleID
        ? { ...r, name: input.name ?? r.name, capabilities: input.capabilities ?? r.capabilities }
        : r,
    );
    try {
      const role = await api.updateRole(this.vaultID, roleID, input);
      // Replace the optimistic row with the server's canonical one
      // (preserves any server-side normalisation, e.g. dedup).
      if (here()) this.roles = this.roles.map((r) => (r.id === roleID ? role : r));
      return role;
    } catch (e) {
      if (here()) {
        this.roles = prev;
        this.failed(e);
      }
      throw e;
    }
  }

  async deleteRole(roleID: string): Promise<void> {
    if (!this.vaultID) return;
    const here = this.here();
    const prev = this.roles;
    this.roles = this.roles.filter((r) => r.id !== roleID);
    try {
      await api.deleteRole(this.vaultID, roleID);
    } catch (e) {
      if (here()) {
        this.roles = prev;
        this.failed(e);
      }
      throw e;
    }
  }
}

function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'capability_missing':
        return err.capability
          ? fmt(tm.errors.missingCapability, { capability: err.capability })
          : tm.errors.forbidden;
      case 'last_admin':
        return tm.errors.lastAdmin;
      case 'self_remove':
        return tm.errors.selfRemove;
      case 'owner_protected':
        return tm.errors.ownerProtected;
      case 'seed_role_immutable':
      case 'seed_role':
        return tm.errors.seedRole;
      case 'role_in_use':
        return tm.errors.roleInUse;
      case 'role_name_taken':
        return tm.errors.roleNameTaken;
      case 'invite_expired':
        return tm.errors.inviteExpired;
      case 'invite_revoked':
        return tm.errors.inviteRevoked;
      case 'validation_failed':
        return err.detail ?? tm.errors.invalidFields;
      default:
        return errorMessage(err);
    }
  }
  return errorMessage(err);
}

export const vaultMembers = new VaultMembersStore();
