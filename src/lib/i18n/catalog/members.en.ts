import type { Catalog } from '../core.svelte.ts';
import type { messages } from './members.ts';

export default {
  errors: {
    missingCapability: 'Missing capability: {capability}',
    forbidden: 'You don’t have permission for that action.',
    lastAdmin: 'You can’t remove or demote the last admin.',
    selfRemove: 'You can’t remove yourself from the book.',
    ownerProtected: 'The book owner can’t be removed or demoted below Admin. Transfer ownership first.',
    seedRole: 'Built-in roles can’t be edited or deleted.',
    roleInUse: 'Can’t delete a role that still has members. Reassign them first.',
    roleNameTaken: 'A role with that name already exists.',
    inviteExpired: 'This invite has expired.',
    inviteRevoked: 'This invite was already revoked.',
    invalidFields: 'The form has invalid fields.',
  },
  capGroups: { Notes: 'Notes', Members: 'Members', Roles: 'Roles', Vault: 'Book', Audit: 'Audit' },
  caps: {
    'note.read': 'Read notes',
    'note.create': 'Create notes',
    'note.edit': 'Edit notes',
    'note.delete': 'Delete notes',
    'note.move': 'Move notes',
    'members.invite': 'Invite members',
    'members.manage': 'Manage members',
    'roles.manage': 'Manage roles',
    'vault.manage': 'Manage book',
    'vault.export': 'Export book',
    'vault.federate': 'Federate book',
    'webhook.manage': 'Manage integrations (webhooks)',
    'audit.read': 'Read audit log',
  },
} satisfies Catalog<typeof messages>;
