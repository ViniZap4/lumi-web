// pt-BR source catalog: Settings → Conta → Segundo fator (SPEC-ENTERPRISE
// §13). Only the lazy MFA settings chunk imports it.
import { namespace } from '../core.svelte.ts';

export const messages = {
  title: 'Segundo fator',
  titleFor: 'Segundo fator · {account}',
  lead: 'Um código do app autenticador, além da senha, para entrar e para ações sensíveis.',
  loading: 'Carregando…',
  on: 'Ativado: app autenticador cadastrado.',
  off: 'Desativado: nenhum fator cadastrado.',
  required: 'Este servidor exige um segundo fator.',
  restricted: 'Esta sessão só serve para configurar o segundo fator. Cadastre o app autenticador para usar o lumi.',
  unlocked: 'Segundo fator ativado. A sessão está liberada.',
  unavailable: 'Este servidor ainda não permite cadastrar um segundo fator.',
  factor: 'App autenticador',
  added: 'Cadastrado em {date}',
  lastUsed: 'Último uso em {date}',
  neverUsed: 'Ainda não usado',
  enrol: 'Configurar app autenticador',
  enrolLead: 'Adicione esta chave ao app autenticador (1Password, Google Authenticator, Aegis…) e digite o código de 6 dígitos que ele mostrar.',
  secret: 'Chave',
  copy: 'Copiar',
  copied: 'Copiado',
  openLink: 'Abrir no app autenticador',
  code: 'Código de 6 dígitos',
  confirm: 'Confirmar',
  cancel: 'Cancelar',
  remove: 'Remover',
  removeConfirm: 'Remover o app autenticador desta conta?',
  yes: 'Remover',
  no: 'Manter',
  removed: 'Fator removido.',
  recoveryLeft: {
    zero: 'Nenhum código de recuperação restante',
    one: '1 código de recuperação restante',
    other: '{n} códigos de recuperação restantes',
  },
  regenerate: 'Gerar novos códigos',
  codesTitle: 'Códigos de recuperação',
  codesLead: 'Guarde estes códigos agora: cada um entra uma vez se você perder o app autenticador. Eles não aparecem de novo e o lumi não os guarda.',
  download: 'Baixar .txt',
  done: 'Já guardei',
  fileHeader: 'Códigos de recuperação do lumi ({account}). Cada código vale uma vez.',
  err: {
    invalid_code: 'Código inválido. Confira o app autenticador e tente de novo.',
    secret_key_missing: 'Este servidor ainda não permite cadastrar um segundo fator.',
    mfa_required_by_policy: 'O servidor exige um segundo fator: não dá para remover o último.',
    rate_limited: 'Muitas tentativas. Espere alguns minutos.',
  },
};

export default namespace('mfa', messages);
