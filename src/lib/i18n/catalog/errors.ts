// pt-BR source catalog: server error codes mapped to copy (the codes
// themselves are never translated; see lib/error-message.ts).
import { namespace } from '../core.svelte.ts';

export const messages = {
  code: {
    invalid_credentials: 'Usuário ou senha inválidos.',
    registration_closed: 'Este servidor não aceita cadastros. Peça um convite a um administrador.',
    consent_required: 'Você precisa aceitar os Termos de Uso e a Política de Privacidade.',
    username_taken: 'Esse nome de usuário já está em uso.',
    validation_failed: 'O formulário tem campos inválidos.',
    rate_limited: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
    session_expired: 'Sua sessão expirou. Entre novamente.',
    invite_expired: 'Este convite expirou. Peça um novo.',
    invite_revoked: 'Este convite foi revogado.',
    invite_exhausted: 'Este convite já foi usado.',
    invite_invalid: 'Este link de convite é inválido.',
    network_error: 'Não foi possível falar com o servidor.',
    invalid_json: 'Resposta JSON inválida.',
    no_account: 'Nenhuma conta deste aparelho está ligada a este livro.',
    sign_in_first: 'Entre numa conta primeiro.',
    forbidden: 'Você não tem permissão para essa ação.',
    capability_missing: 'Falta a permissão: {capability}',
    federation_conflict: 'Esse vínculo de federação já foi revogado.',
    federation_join_forbidden: 'Você não tem permissão para entrar em federações neste servidor.',
    stale_address: 'A nota mudou desde então: nada foi desfeito.',
  },
  locked: 'Conta bloqueada — tente de novo em {min} min',
  lockedLater: 'Conta bloqueada — tente de novo mais tarde.',
  unknown: 'Erro desconhecido.',
};

export default namespace('errors', messages);
