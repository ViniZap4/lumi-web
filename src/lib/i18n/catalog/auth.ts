// pt-BR source catalog: sign-in / sign-up / invites, server URLs and
// account status reasons.
import { SERVER_LOCKED } from '../../fixed-server.ts';
import { namespace } from '../core.svelte.ts';

export const messages = {
  login: {
    subtitle: 'Notas em markdown, local-first, sincronizadas com o seu próprio servidor.',
    signInTitle: 'Entrar',
    addServer: SERVER_LOCKED ? 'Adicionar conta' : 'Adicionar servidor',
    inviteA: 'Você foi convidado para um livro. Escolha',
    inviteB: 'se é novo por aqui, ou',
    inviteC: 'se já tem uma conta neste servidor — de um jeito ou de outro, você entra no livro ao enviar.',
    tabsLabel: 'Conta',
    signIn: 'Entrar',
    createAccount: 'Criar conta',
    signupClosed: 'Neste servidor, contas são criadas por convite.',
    server: 'Servidor',
    serverPlaceholder: 'https://lumi.exemplo.com',
    probing: 'verificando servidor…',
    noInfo: ' · versão sem /api/info (sem sincronização ao vivo da lista)',
    insecure: 'Conexão sem criptografia (http://). Use só em rede local confiável.',
    hide: 'ocultar',
    username: 'Usuário',
    displayName: 'Nome de exibição',
    optional: 'opcional',
    displayNamePlaceholder: 'Nome de exibição (opcional)',
    password: 'Senha',
    showConsent: 'Mostrar opções de consentimento',
    hideConsent: 'Ocultar opções de consentimento',
    tosPlaceholder: 'Versão dos Termos de Uso (do operador)',
    tosLabel: 'Versão dos Termos de Uso',
    privacyPlaceholder: 'Versão da Política de Privacidade (do operador)',
    privacyLabel: 'Versão da Política de Privacidade',
    consent: 'Aceito os Termos de Uso e a Política de Privacidade.',
    remember: 'Lembrar neste aparelho',
    rememberOn: 'A sessão fica guardada neste navegador, cifrada com uma chave que não sai dele.',
    rememberOff: 'A sessão vale só nesta aba e some ao fechá-la.',
    createAndJoin: 'Criar conta e entrar no livro',
    signInAndJoin: 'Entrar e abrir o livro',
    cancel: 'Cancelar',
    footer: 'Suas notas continuam como arquivos markdown no seu servidor.',
  },
  probe: {
    mixedContent: 'Esta página é HTTPS e o navegador bloqueia acesso a servidores http:// (conteúdo misto). Use https:// no servidor.',
    duplicate: 'Este é o mesmo servidor já cadastrado como {url}; vamos usar essa URL.',
    thisPage: 'esta página',
    unreachable: 'Não foi possível falar com o servidor. Se ele estiver no ar, ele não aceita acesso a partir de {origin}: peça ao administrador para incluir {origin} em LUMI_ALLOWED_ORIGINS.',
  },
  url: {
    empty: 'Informe a URL do servidor.',
    invalid: 'URL inválida.',
    scheme: 'Use uma URL http(s).',
    credentials: 'A URL não pode conter usuário ou senha.',
    noHost: 'URL sem host.',
    insecureHttp: 'http:// só é aceito para localhost, IPs privados e *.local. Use https://.',
  },
  reason: {
    sessionExpired: 'sessão expirada',
    signInAgain: 'entre novamente',
  },
};

export default namespace('auth', messages);
