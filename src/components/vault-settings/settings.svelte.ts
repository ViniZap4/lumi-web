// The book settings' state and actions (members, invites,
// roles, sharing, federation). BookSettingsPage renders the tabs and
// owns the keyboard; the tab components read and act through this.
//
// Capability gating is UX only: the server enforces every capability.

import { tick } from 'svelte';
import { auth } from '../../lib/auth.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { vaultMembers, type CreateInviteInput, type CreateRoleInput, type UpdateRoleInput } from '../../lib/vaultmembers.svelte.ts';
import { federation, validateMemberKey } from '../../lib/federation.svelte.ts';
import { isNoAnswer } from '../../lib/api.ts';
import { publishScope } from '../../lib/publish.ts';
import { ApiError, type Federation, type FederationInvite, type FederatedMember, type Invite, type RemoteMember, type RemoteRole } from '../../lib/types.ts';
import { CAPABILITY_CATALOGUE, hasCapability } from '../../lib/capabilities.ts';
import { holdUnsaved } from '../../lib/unsaved.ts';
import tb from '../../lib/i18n/catalog/bookSettings.ts';
import { errorMessage } from '../../lib/error-message.ts';
import { defaultExpiresAtInputValue, memberErrorText, transferErrorText, copyErrorText, fedErrorText } from './format.ts';

/** Unsaved edits, or something shown only once. */
export type Held = 'edits' | 'token';

export class VaultSettingsController {
  // ---- capability gates (UX only — server still enforces) ----
  //
  // Use the wildcard-aware hasCapability so an Admin (role granted `*`)
  // sees every affordance. Previous slice used raw .includes() with
  // misspelled namespace strings — neither one worked for admins.
  /** The members and roles in the store are this book's. */
  readonly ready = $derived.by(() => vaultMembers.loadedVaultID != null && vaultMembers.loadedVaultID === vaults.selectedID);
  readonly myCaps = $derived.by(() => (this.ready ? vaultMembers.capabilitiesOf(auth.user?.id) : []));
  readonly canManageMembers = $derived.by(() => hasCapability(this.myCaps, 'members.manage'));
  readonly canInvite = $derived.by(() => hasCapability(this.myCaps, 'members.invite'));
  readonly canManageRoles = $derived.by(() => hasCapability(this.myCaps, 'roles.manage'));
  readonly canExport = $derived.by(() => hasCapability(this.myCaps, 'vault.export'));
  readonly canFederate = $derived.by(() => hasCapability(this.myCaps, 'vault.federate'));
  readonly canManageVault = $derived.by(() => hasCapability(this.myCaps, 'vault.manage'));
  /** Integrações (SPEC-EVENTS §6.1): webhook.manage, seeded on Admin only. */
  readonly canManageWebhooks = $derived.by(() => hasCapability(this.myCaps, 'webhook.manage'));

  // ---- ownership (v3 Phase O) ----
  //
  // The owner badge + guards compare member user_ids to the vault DTO's
  // owner_user_id; the transfer section only renders for the owner.
  readonly ownerID = $derived.by(() => vaults.selectedOwnerID);
  readonly iAmOwner = $derived.by(() => vaults.isOwner(auth.user?.id));
  readonly transferCandidates = $derived.by(() => 
    vaultMembers.members.filter((m) => m.user_id !== this.ownerID),
  );

  // ---- per-row error feedback ----
  rowError = $state<string | null>(null);
  pendingRemove = $state<RemoteMember | null>(null);
  /** The active invite whose row asks before it is revoked. */
  pendingRevokeInvite = $state<Invite | null>(null);
  /** An answer is on its way: a second press sends nothing. */
  sending = $state(false);
  private once = async (send: () => Promise<void>, fail: (e: unknown) => void): Promise<void> => {
    if (this.sending) return;
    this.sending = true;
    try {
      await send();
    } catch (e) {
      // Without an answer the question would ask what may be done already.
      if (isNoAnswer(e)) this.pendingRemove = this.pendingDeleteRole = this.pendingRemoveFedMember = null;
      fail(e);
    } finally {
      this.sending = false;
    }
  };
  pendingDeleteRole = $state<RemoteRole | null>(null);

  // ---- transfer-ownership state ----
  transferTargetID = $state<string>('');
  pendingTransfer = $state<RemoteMember | null>(null);
  transferSubmitting = $state(false);
  transferError = $state<string | null>(null);

  // ---- send-a-copy state ----
  copyUsername = $state('');
  copySubmitting = $state(false);
  copyError = $state<string | null>(null);
  copySent = $state<{ name: string; slug: string; recipient: string } | null>(null);

  // ---- role-editor state (used by Roles tab) ----
  roleEditorOpen = $state(false);
  editingRoleID = $state<string | null>(null); // null = creating
  roleEditorName = $state('');
  roleEditorCaps = $state<Set<string>>(new Set());
  roleEditorSubmitting = $state(false);
  roleEditorError = $state<string | null>(null);

  // Group catalogue entries for the editor UI (a getter: group names
  // follow the active language).
  get capabilityGroups(): Array<[string, typeof CAPABILITY_CATALOGUE]> {
    const groups: Record<string, typeof CAPABILITY_CATALOGUE> = {};
    for (const c of CAPABILITY_CATALOGUE) {
      (groups[c.group] ||= []).push(c);
    }
    return Object.entries(groups);
  }

  // ---- federation state (v3 F-phases) ----
  fedRowError = $state<string | null>(null);
  pendingRevokeFederation = $state<Federation | null>(null);
  fedRevokeSubmitting = $state(false);
  /** The link (id) whose "Retomar" question is open, under its row. */
  resumingFederation = $state<string | null>(null);
  pendingRemoveFedMember = $state<FederatedMember | null>(null);
  pendingRevokeFedInvite = $state<FederationInvite | null>(null);

  // Federation-invite create form. Both fields optional: hint pins the
  // invite to one server URL, blank expiry defers to the server.
  fedInviteOpen = $state(false);
  fedInviteServerHint = $state('');
  fedInviteExpiresAt = $state('');
  fedInviteSubmitting = $state(false);
  fedInviteError = $state<string | null>(null);
  // M2/M3: a one-way mirror, optionally allowed to publish publicly.
  // Not chosen at first: a replica lets the other server write here.
  fedInviteMode = $state<'replica' | 'mirror' | null>(null);
  fedPublish = $state(false);
  fedPublishScope = $state<'flagged' | 'all' | 'folder'>('flagged');
  fedPublishFolder = $state('');
  fedPublishIndex = $state(false);
  fedPublishConsent = $state(false);
  // The raw token — held in memory only, shown ONCE after creation.
  lastFedInviteToken = $state<string | null>(null);
  fedTokenCopiedAt = $state(0);

  // Federated-member add form.
  fedMemberKey = $state('');
  fedMemberRoleID = $state('');
  fedMemberSubmitting = $state(false);
  fedMemberError = $state<string | null>(null);

  // ---- create-invite form state ----
  createOpen = $state(false);
  inviteRoleID = $state<string>('');
  inviteMaxUses = $state<number>(1);
  inviteExpiresAt = $state<string>(defaultExpiresAtInputValue());
  inviteEmailHint = $state('');
  inviteSubmitting = $state(false);
  inviteError = $state<string | null>(null);
  lastCreatedURL = $state<string | null>(null);
  copiedAt = $state<number>(0);
  private linkCopied = false;

  install(): void {
    // What a reload would lose: a changed form, or something shown once.
    $effect(() => holdUnsaved(() => !!this.held() || this.roleEditorOpen));
    // No form starts on a role: the person chooses what to give. One that is
    // not this book's (or no longer is) goes back to none, never to another.
    $effect(() => {
      const roles = this.ready ? vaultMembers.roles : [];
      const has = (id: string) => roles.some((r) => r.id === id);
      if (!has(this.inviteRoleID)) this.inviteRoleID = '';
      if (!has(this.fedMemberRoleID)) this.fedMemberRoleID = '';
    });
  }

  // ---- what leaving this book would lose ----
  private holders = new Set<() => Held | null>();
  /** A tab says what it holds; returns the undo (for an $effect). */
  hold = (f: () => Held | null): (() => void) => {
    this.holders.add(f);
    return () => void this.holders.delete(f);
  };
  held(): Held | null {
    if ((this.lastFedInviteToken && !this.fedTokenCopiedAt) || (this.lastCreatedURL && !this.linkCopied)) return 'token';
    return this.heldByTab();
  }
  /** … and what changing tab would: the rest stays here. */
  heldByTab(): Held | null {
    const all = [...this.holders].map((f) => f());
    return all.includes('token') ? 'token' : all.includes('edits') ? 'edits' : null;
  }

  /** Esc: close the topmost layer (a confirm, then an inline form).
   *  false when nothing was open (the modal itself closes). */
  dismiss(): boolean {
    // On its way already: closing the question would look like a cancel.
    if (this.sending || this.transferSubmitting || this.fedRevokeSubmitting) return true;
    if (this.heldRole && !this.roleSending) return void (this.heldRole = null), true;
    if (this.pendingRemove) return void (this.pendingRemove = null), true;
    if (this.pendingRevokeInvite) return void (this.pendingRevokeInvite = null), true;
    if (this.pendingRevokeFedInvite) return void (this.pendingRevokeFedInvite = null), true;
    if (this.pendingTransfer) return void (this.pendingTransfer = null), true;
    if (this.pendingDeleteRole) return void (this.pendingDeleteRole = null), true;
    if (this.pendingRevokeFederation) return void (this.pendingRevokeFederation = null), true;
    if (this.pendingRemoveFedMember) return void (this.pendingRemoveFedMember = null), true;
    if (this.resumingFederation) return this.closeResume(null), true;
    if (this.roleEditorOpen) return this.closeRoleEditor(), true;
    if (this.createOpen) return this.closeCreateForm(), true;
    if (this.fedInviteOpen) return void (this.fedInviteOpen = false), true;
    return false;
  }

  // ---- the role of someone who already has one
  // Arrow keys change a focused <select> at once, so what it says is only
  // held: the row asks, and nothing is sent before "Mudar papel".
  heldRole = $state<{ key: string; name: string; from: string; to: RemoteRole } | null>(null);
  roleSending = $state(false);

  /** What the row's select shows. */
  roleShown = (key: string, now: string): string => (this.heldRole?.key === key ? this.heldRole.to.id : now);

  holdRole = (key: string, name: string, now: string, from: string, e: Event): void => {
    const select = e.currentTarget as HTMLSelectElement;
    const to = vaultMembers.roles.find((r) => r.id === select.value);
    if (this.roleSending || !to) {
      select.value = this.roleShown(key, now);
      return;
    }
    this.pendingRemove = null;
    this.heldRole = to.id === now ? null : { key, name, from, to };
  };

  confirmRole = async (send: (role: RemoteRole) => Promise<void>, fail: (e: unknown) => void): Promise<void> => {
    const held = this.heldRole;
    // A role deleted while the row asked is not sent.
    if (!held || this.roleSending || !vaultMembers.roles.some((r) => r.id === held.to.id)) return void (this.heldRole = null);
    this.roleSending = true;
    try {
      await send(held.to);
    } catch (e) {
      fail(e);
    } finally {
      this.roleSending = false;
      this.heldRole = null;
    }
  };

  confirmMemberRole = (m: RemoteMember): Promise<void> => {
    this.rowError = null;
    return this.confirmRole((r) => vaultMembers.changeRole(m.user_id, r.id), (e) => (this.rowError = memberErrorText(e)));
  };

  confirmRemove = async (): Promise<void> => {
    const m = this.pendingRemove;
    if (!m || this.sending) return;
    this.rowError = null;
    await this.once(async () => {
      await vaultMembers.removeMember(m.user_id);
      this.pendingRemove = null;
    }, (e) => (this.rowError = memberErrorText(e)));
  };

  openTransferConfirm = (): void => {
    this.transferError = null;
    const target = this.transferCandidates.find((m) => m.user_id === this.transferTargetID);
    if (!target) {
      this.transferError = tb.errors.pickMember;
      return;
    }
    this.pendingTransfer = target;
  };

  confirmTransfer = async (): Promise<void> => {
    if (!this.pendingTransfer || !vaults.selectedID || this.transferSubmitting) return;
    this.transferSubmitting = true;
    this.transferError = null;
    try {
      const id = vaults.selectedID;
      await vaults.transferOwnership(id, this.pendingTransfer.user_id);
      // The new owner gains an untouchable Admin-equivalent grant, so
      // the member list's roles/caps may have changed server-side.
      // It is done: the question does not wait for the list.
      if (vaultMembers.vaultID === id) void vaultMembers.reread();
      this.pendingTransfer = null;
      this.transferTargetID = '';
    } catch (e) {
      this.pendingTransfer = null;
      this.transferError = transferErrorText(e);
      if (isNoAnswer(e)) {
        void vaults.load();
        void vaultMembers.reread();
      }
    } finally {
      this.transferSubmitting = false;
    }
  };

  submitCopy = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (this.copySubmitting || !vaults.selectedID) return;
    const recipient = this.copyUsername.trim();
    if (!recipient) {
      this.copyError = tb.errors.recipientRequired;
      return;
    }
    this.copySubmitting = true;
    this.copyError = null;
    this.copySent = null;
    try {
      const fork = await vaults.sendCopy(vaults.selectedID, recipient);
      this.copySent = { name: fork.name, slug: fork.slug, recipient };
      this.copyUsername = '';
    } catch (e) {
      this.copyError = copyErrorText(e, recipient);
    } finally {
      this.copySubmitting = false;
    }
  };

  openCreateForm = (): void => {
    this.createOpen = true;
    this.inviteError = null;
    this.lastCreatedURL = null;
  };

  closeCreateForm = (): void => {
    this.createOpen = false;
    this.inviteError = null;
    this.inviteRoleID = '';
    this.inviteEmailHint = '';
    this.inviteMaxUses = 1;
    this.inviteExpiresAt = defaultExpiresAtInputValue();
    // Don't drop lastCreatedURL — the user may still want to copy it.
  };

  submitInvite = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (this.inviteSubmitting) return;
    if (!this.inviteRoleID) return;
    const expIso = new Date(this.inviteExpiresAt).toISOString();
    if (Number.isNaN(new Date(this.inviteExpiresAt).getTime())) {
      this.inviteError = tb.common.invalidExpiry;
      return;
    }
    this.inviteSubmitting = true;
    this.inviteError = null;
    try {
      const input: CreateInviteInput = {
        role_id: this.inviteRoleID,
        max_uses: this.inviteMaxUses,
        expires_at: expIso,
        email_hint: this.inviteEmailHint.trim() || undefined,
      };
      const created = await vaultMembers.createInvite(input);
      this.lastCreatedURL = created.url;
      this.linkCopied = false;
      this.closeCreateForm();
    } catch (e) {
      this.inviteError = errorMessage(e);
    } finally {
      this.inviteSubmitting = false;
    }
  };

  copyURL = async (url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      this.copiedAt = Date.now();
      if (url === this.lastCreatedURL) this.linkCopied = true;
    } catch {
      // Clipboard may be unavailable (insecure context, etc.). Fall
      // back to a transient selection prompt? Skip for now.
    }
  };

  confirmRevokeInvite = async (): Promise<void> => {
    const invite = this.pendingRevokeInvite;
    if (!invite || this.sending) return;
    this.rowError = null;
    await this.once(async () => {
      await vaultMembers.revokeInvite(invite.token);
      if (this.lastCreatedURL?.includes(invite.token)) this.lastCreatedURL = null;
    }, (e) => (this.rowError = errorMessage(e)));
    this.pendingRevokeInvite = null;
  };

  openFedInviteForm = (): void => {
    this.fedInviteOpen = true;
    this.fedInviteError = null;
    this.lastFedInviteToken = null;
  };

  closeFedInviteForm = (): void => {
    this.fedInviteOpen = false;
    this.fedInviteError = null;
    this.fedInviteServerHint = '';
    this.fedInviteExpiresAt = '';
    this.fedInviteMode = null;
    this.fedPublish = false;
    this.fedPublishScope = 'flagged';
    this.fedPublishFolder = '';
    this.fedPublishIndex = false;
    this.fedPublishConsent = false;
    // Don't drop lastFedInviteToken — the operator may still need to
    // copy it; it's gone for good once the modal closes.
  };

  submitFedInvite = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (this.fedInviteSubmitting || !this.fedInviteMode) return;
    let expIso: string | undefined;
    if (this.fedInviteExpiresAt) {
      const t = new Date(this.fedInviteExpiresAt).getTime();
      if (Number.isNaN(t)) {
        this.fedInviteError = tb.common.invalidExpiry;
        return;
      }
      expIso = new Date(this.fedInviteExpiresAt).toISOString();
    }
    const publishing = this.fedInviteMode === 'mirror' && this.fedPublish;
    const scope = publishing ? publishScope(this.fedPublishScope, this.fedPublishFolder) : null;
    if (publishing && scope == null) {
      this.fedInviteError = tb.errors.publishFolder;
      return;
    }
    if (publishing && !this.fedPublishConsent) {
      this.fedInviteError = tb.errors.publishConsent;
      return;
    }
    this.fedInviteSubmitting = true;
    this.fedInviteError = null;
    try {
      const created = await federation.createInvite({
        server_url_hint: this.fedInviteServerHint.trim() || undefined,
        expires_at: expIso,
        ...(this.fedInviteMode === 'mirror' ? { mode: 'mirror' as const } : {}),
        ...(publishing && scope ? { publish: { allowed: true, scope, index: this.fedPublishIndex } } : {}),
      });
      this.lastFedInviteToken = created.token;
      this.fedTokenCopiedAt = 0;
      this.closeFedInviteForm();
    } catch (e) {
      this.fedInviteError = fedErrorText(e);
    } finally {
      this.fedInviteSubmitting = false;
    }
  };

  copyFedToken = async (token: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(token);
      this.fedTokenCopiedAt = Date.now();
    } catch {
      // Clipboard may be unavailable (insecure context, etc.).
    }
  };

  confirmRevokeFedInvite = async (): Promise<void> => {
    const inv = this.pendingRevokeFedInvite;
    if (!inv || this.sending) return;
    this.fedRowError = null;
    await this.once(() => federation.revokeInvite(inv.token), (e) => (this.fedRowError = fedErrorText(e)));
    this.pendingRevokeFedInvite = null;
  };

  /** The focus goes back to the row: its button may be gone. */
  closeResume = (error: string | null): void => {
    const id = this.resumingFederation;
    this.resumingFederation = null;
    this.fedRowError = error;
    if (id) void tick().then(() => document.getElementById(`fed-row-${id}`)?.focus());
  };

  confirmRevokeFederation = async (): Promise<void> => {
    if (!this.pendingRevokeFederation || this.fedRevokeSubmitting) return;
    this.fedRevokeSubmitting = true;
    this.fedRowError = null;
    try {
      await federation.revokeFederation(this.pendingRevokeFederation.id);
      this.pendingRevokeFederation = null;
    } catch (e) {
      this.pendingRevokeFederation = null;
      this.fedRowError = fedErrorText(e);
    } finally {
      this.fedRevokeSubmitting = false;
    }
  };

  submitFedMember = async (e: Event): Promise<void> => {
    e.preventDefault();
    const key = this.fedMemberKey.trim();
    if (this.fedMemberSubmitting || !this.fedMemberRoleID || !key) return;
    // Client-side pre-check so a malformed key doesn't need a
    // round-trip; the server revalidates (400 validation) anyway.
    const problem = validateMemberKey(key);
    if (problem) {
      this.fedMemberError = problem;
      return;
    }
    this.fedMemberSubmitting = true;
    this.fedMemberError = null;
    try {
      await federation.addMember(key, this.fedMemberRoleID);
      this.fedMemberKey = '';
      this.fedMemberRoleID = '';
    } catch (e) {
      this.fedMemberError = fedErrorText(e);
    } finally {
      this.fedMemberSubmitting = false;
    }
  };

  confirmFedMemberRole = (m: FederatedMember): Promise<void> => {
    this.fedRowError = null;
    return this.confirmRole((r) => federation.changeMemberRole(m.member_key, r.id, r.name), (e) => (this.fedRowError = fedErrorText(e)));
  };

  confirmRemoveFedMember = async (): Promise<void> => {
    const m = this.pendingRemoveFedMember;
    if (!m || this.sending) return;
    this.fedRowError = null;
    await this.once(async () => {
      await federation.removeMember(m.member_key);
      this.pendingRemoveFedMember = null;
    }, (e) => (this.fedRowError = fedErrorText(e)));
  };

  openCreateRole = (): void => {
    this.editingRoleID = null;
    this.roleEditorName = '';
    this.roleEditorCaps = new Set();
    this.roleEditorError = null;
    this.roleEditorOpen = true;
  };

  openEditRole = (r: RemoteRole): void => {
    this.editingRoleID = r.id;
    this.roleEditorName = r.name;
    this.roleEditorCaps = new Set(r.capabilities);
    this.roleEditorError = null;
    this.roleEditorOpen = true;
  };

  closeRoleEditor = (): void => {
    this.roleEditorOpen = false;
    this.roleEditorError = null;
  };

  toggleCap = (id: string): void => {
    // Re-assigning the Set is what makes Svelte 5's $state notice the
    // change — mutating in-place doesn't re-trigger reactivity for
    // built-in collection types.
    const next = new Set(this.roleEditorCaps);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.roleEditorCaps = next;
  };

  submitRoleEditor = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (this.roleEditorSubmitting) return;
    const name = this.roleEditorName.trim();
    if (!name) {
      this.roleEditorError = tb.errors.roleName;
      return;
    }
    const caps = Array.from(this.roleEditorCaps).sort();
    this.roleEditorSubmitting = true;
    this.roleEditorError = null;
    try {
      if (this.editingRoleID == null) {
        const input: CreateRoleInput = { name, capabilities: caps };
        await vaultMembers.createRole(input);
      } else {
        const input: UpdateRoleInput = { name, capabilities: caps };
        await vaultMembers.updateRole(this.editingRoleID, input);
      }
      this.closeRoleEditor();
    } catch (e) {
      this.roleEditorError = errorMessage(e);
    } finally {
      this.roleEditorSubmitting = false;
    }
  };

  confirmDeleteRole = async (): Promise<void> => {
    const r = this.pendingDeleteRole;
    if (!r || this.sending) return;
    this.rowError = null;
    await this.once(async () => {
      await vaultMembers.deleteRole(r.id);
      this.pendingDeleteRole = null;
    }, (e) => (this.rowError = errorMessage(e)));
  };
}
