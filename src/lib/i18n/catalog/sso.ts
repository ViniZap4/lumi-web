// pt-BR source catalog: single sign-on, second factor and step-up
// (SPEC-ENTERPRISE §9, §13). Only lazy chunks import it (login steps,
// SSO return, book grants), so it stays off the shell.
import { namespace } from '../core.svelte.ts';

export const messages = {
  second: {
    mfaLead: 'Digite o código do seu app autenticador.',
    linkLead: 'Este login ainda não está ligado a uma conta. Entre com a sua conta deste servidor para ligá-lo.',
    linkLeadNamed: 'O seu login do provedor {name} ainda não está ligado a uma conta. Entre com a sua conta deste servidor para ligá-lo.',
    code: 'Código',
    recovery: 'Código de recuperação',
    useRecovery: 'Usar um código de recuperação',
    useTotp: 'Usar o app autenticador',
    confirm: 'Confirmar',
    noMethod: 'Esta conta só tem chave de acesso (passkey). Entre pelo app da web quando ela estiver disponível aqui.',
  },
  sso: {
    failed: 'Não foi possível entrar pelo provedor. Tente de novo.',
    or: 'ou',
    with: 'Entrar com {name}',
  },
  waiting: {
    title: 'Pedido enviado aos administradores.',
    body: 'Você ainda não tem conta aqui. Tente de novo depois que aceitarem.',
  },
  identities: {
    title: 'Logins externos',
    since: 'Ligado em {date}',
    waiting: 'Ligado por um administrador. Confirme só se for seu.',
    refuse: 'Recusar',
    done: 'Pronto.',
    gone: 'Não está mais esperando.',
  },
  org: {
    open: 'Entrar com minha organização',
    label: 'Domínio ou e-mail da sua organização',
    placeholder: 'exemplo.com.br',
    hint: 'Do e-mail, só o que vem depois do @ é enviado.',
    go: 'Continuar',
    looking: 'Procurando…',
    ask: 'Este é o login da sua organização? Continue só se reconhecer o nome: é nele que você vai digitar a sua senha.',
    none: 'Não encontramos um login de organização com esse link ou domínio. Confira com quem cuida do lumi na sua organização.',
    retry: 'Tentar de novo',
    used: 'Usado antes neste aparelho.',
    forget: 'Esquecer',
  },
  stepUp: {
    lead: 'Confirme que é você para continuar.',
    password: 'Senha',
    cancel: 'Cancelar',
  },
  code: {
    sso_groups_unavailable: 'Não foi possível confirmar os seus grupos no provedor. Tente de novo em instantes.',
    sso_cancelled: 'O login pelo provedor foi cancelado.',
    mfa_invalid_code: 'Código inválido. Confira o app autenticador e tente de novo.',
    mfa_token_invalid: 'A confirmação expirou. Entre de novo.',
    mfa_enrolment_required: 'Este servidor exige um segundo fator. Configure-o pelo app da web quando o servidor oferecer o cadastro.',
    step_up_required: 'Confirme sua senha para continuar.',
    sso_not_provisioned: 'Esta conta do provedor não tem acesso a este servidor.',
    sso_state_invalid: 'O login expirou ou já foi usado. Tente de novo.',
    sso_token_invalid: 'O provedor de login respondeu algo inválido. Tente de novo.',
    sso_provider_unavailable: 'O provedor de login não respondeu. Tente de novo em instantes.',
    sso_handoff_lost: 'O login começou em outra aba ou expirou. Tente de novo.',
    identity_in_use: 'Essa identidade já está ligada a outra conta.',
    link_confirm_required: 'Confirme a senha da sua conta para ligar este login.',
  },
};

export default namespace('sso', messages);
