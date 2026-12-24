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
    invite_gone: 'Este convite não existe mais. Peça um novo a quem convidou você.',
    invite_exhausted: 'Este convite já foi usado.',
    invite_invalid: 'Este link de convite é inválido.',
    no_answer: 'Sem resposta do servidor. Confira a lista antes de repetir.',
    network_error: 'Não foi possível falar com o servidor.',
    invalid_json: 'Resposta JSON inválida.',
    no_account: 'Nenhuma conta deste aparelho está ligada a este livro.',
    sign_in_first: 'Entre numa conta primeiro.',
    forbidden: 'Você não tem permissão para essa ação.',
    capability_missing: 'Falta a permissão: {capability}',
    federation_conflict: 'Esse vínculo de federação já foi revogado.',
    federation_join_forbidden: 'Você não tem permissão para entrar em federações neste servidor.',
    stale_address: 'A nota mudou desde então: nada foi desfeito.',
    folder_declassify: 'Só quem gerencia a pasta restrita pode tirar notas dela.',
    folder_denied: 'Você não pode escrever nesta pasta.',
    folder_has_files: 'A pasta tem anexos: mova ou apague os anexos antes de renomeá-la.',
    rule_exists: 'Já existe uma pasta restrita com esse nome.',
    folder_conflict: 'Já existe uma nota ou pasta com esse nome no destino.',
    invalid_folder: 'Nome de pasta inválido.',
    folder_nothing: 'Nada foi movido: a pasta não existe ou não há nada nela que você possa mover.',
    org_mismatch: 'Este livro tem pessoas, grupos ou regras de pasta de outra organização: tire-os antes de continuar.',
    trust_required: 'Esse servidor não tem uma confiança ativa do nível necessário.',
    id_retired: 'Este arquivo é uma cópia antiga de uma nota do livro: ele não foi importado.',
    update_refused: 'O servidor não aceitou esta edição.',
  },
  locked: 'Conta bloqueada — tente de novo em {min} min',
  lockedLater: 'Conta bloqueada — tente de novo mais tarde.',
  unknown: 'Erro desconhecido.',
  /** `code`: the server's word, for whoever helps. */
  unmapped: 'Algo deu errado. Tente de novo. ({code})',
};

export default namespace('errors', messages);
