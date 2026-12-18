// pt-BR source catalog: member/role errors and capability labels
// (lib/vaultmembers, lib/capabilities; loaded with the book shell).
import { namespace } from '../core.svelte.ts';

export const messages = {
  errors: {
    missingCapability: 'Falta a permissão: {capability}',
    forbidden: 'Você não tem permissão para isso.',
    lastAdmin: 'Você não pode remover nem rebaixar o último administrador.',
    selfRemove: 'Você não pode remover a si mesmo do livro.',
    ownerProtected: 'O dono do livro não pode ser removido nem rebaixado abaixo de Admin. Transfira a propriedade antes.',
    seedRole: 'Papéis nativos não podem ser editados nem apagados.',
    roleInUse: 'Não dá para apagar um papel que ainda tem membros. Mude o papel deles antes.',
    roleNameTaken: 'Já existe um papel com esse nome.',
    inviteExpired: 'Este convite expirou.',
    inviteRevoked: 'Este convite já foi revogado.',
    invalidFields: 'O formulário tem campos inválidos.',
  },
  capGroups: { Notes: 'Notas', Members: 'Membros', Roles: 'Papéis', Vault: 'Livro', Audit: 'Auditoria' },
  caps: {
    'note.read': 'Ler notas',
    'note.create': 'Criar notas',
    'note.edit': 'Editar notas',
    'note.delete': 'Apagar notas',
    'note.move': 'Mover notas',
    'members.invite': 'Convidar membros',
    'members.manage': 'Gerenciar membros',
    'roles.manage': 'Gerenciar papéis',
    'vault.manage': 'Gerenciar o livro',
    'vault.export': 'Exportar o livro',
    'vault.federate': 'Federar o livro',
    'webhook.manage': 'Gerenciar integrações (webhooks)',
    'audit.read': 'Ler o registro de auditoria',
  },
};

export default namespace('members', messages);
