// pt-BR source catalog: Settings (Configurações). Descriptions marked
// "html" may hold <kbd>/<code>/<strong> and are rendered with {@html};
// they are static copy, never user data.
import { SERVER_LOCKED } from '../../fixed-server.ts';
import { namespace } from '../core.svelte.ts';

export const messages = {
  view: {
    title: 'Configurações',
    close: 'Fechar configurações',
    search: 'Buscar nas configurações',
    sectionsNav: 'Seções das configurações',
    noResults: 'Nenhuma configuração, conta ou livro corresponde a “{query}”.',
  },
  sections: {
    editor: { label: 'Editor', hint: 'Modo de edição, layout, fontes' },
    vim: { label: 'Vim', hint: 'Teclas de escape, mapeamentos, .vimrc' },
    appearance: { label: 'Aparência', hint: 'Tema, legenda' },
    keys: { label: 'Teclas', hint: 'Referência do mapa de teclas' },
    storage: { label: 'Offline e armazenamento', hint: 'Cópias locais, conflitos' },
    account: { label: 'Conta', hint: SERVER_LOCKED ? 'Contas e entrada' : 'Servidores e entrada' },
    ai: { label: 'IA e agentes', hint: 'Tokens, consentimentos' },
    general: { label: 'Geral', hint: 'Ao abrir o lumi, ao abrir um livro, idioma' },
  },
  general: {
    title: 'Geral',
    launch: {
      title: 'Ao abrir o lumi',
      /** html */
      desc: 'Início mostra hoje, as notas recentes e os livros de todas as contas. Um link para uma nota sempre abre a nota. <kbd>Space g h</kbd> volta ao Início.',
      home: 'Início',
      homeFull: 'Início',
      last: 'Última nota',
      lastFull: 'Última nota aberta',
    },
    book: {
      title: 'Ao abrir um livro',
      /** html */
      desc: 'Raiz: o explorador abre na raiz do livro. Pasta da última nota: abre na pasta dela, com a nota selecionada. Última nota: no mesmo estado (divisões, modos de visualização e rolagem). Vale para abrir pelo Início, por <kbd>gb</kbd>, <kbd>[</kbd> <kbd>]</kbd> e pela paleta.',
      root: 'Raiz',
      rootFull: 'Navegação na raiz do livro',
      lastFolder: 'Pasta da última nota',
      lastFolderFull: 'Navegação na pasta da última nota',
      lastNote: 'Última nota',
      lastNoteFull: 'Última nota, no mesmo estado',
    },
  },
  editor: {
    title: 'Editor',
    editMode: {
      title: 'Modo de edição',
      /** html, {key} */
      desc: 'Ao vivo esconde a sintaxe markdown fora da linha do cursor; Fonte a mostra crua. <kbd>{key}</kbd>',
      live: 'Ao vivo',
      source: 'Fonte',
    },
    previewSplit: {
      title: 'Mostrar a prévia ao lado da fonte',
      /** html, {key} */
      desc: 'No modo Fonte, a nota renderizada fica à direita e rola junto com o editor. Alterne com <kbd>\\p</kbd>, <kbd>{key}</kbd> ou <kbd>:preview split</kbd>.',
    },
    suggestSource: {
      title: 'Sugestões no Fonte',
      /** html */
      desc: 'Ao digitar no Fonte, sugere links, títulos, tags, callouts, linguagens de código e chaves de frontmatter. <kbd>Tab</kbd> aceita, <kbd>Esc</kbd> fecha.',
    },
    suggestLive: {
      title: 'Sugestões no Ao vivo',
      /** html, {key} */
      desc: 'As mesmas sugestões no modo Ao vivo. Desligado: só <kbd>{key}</kbd> abre o seletor de links.',
    },
    suggestWords: {
      title: 'Palavras usadas',
      /** html */
      desc: 'Completa palavras já usadas nesta nota e neste livro. Só <kbd>Tab</kbd> ou <kbd>Ctrl-y</kbd> aceitam; <kbd>Enter</kbd> continua criando uma linha.',
    },
    suggestSnippets: {
      title: 'Snippets (/)',
      /** html */
      desc: '<kbd>/</kbd> + um nome insere uma tabela, callout, bloco de código, tarefa, título, data…',
    },
    suggestClosers: {
      title: 'Fechar marcações',
      /** html */
      desc: 'Depois de <kbd>**</kbd>, <kbd>`</kbd>, <kbd>[</kbd>… oferece o marcador de fechamento. Só <kbd>Tab</kbd> ou <kbd>Ctrl-y</kbd> aceitam.',
    },
    linkFormat: {
      title: 'Formato dos links',
      /** html */
      desc: 'Como ficam os links que o lumi escreve (o seletor <kbd>[[</kbd>, copiar link, arrastar uma nota). As duas formas são sempre lidas.',
      markdown: 'Markdown — caminho explícito (recomendado)',
      wiki: 'Wikilink — estilo Obsidian',
    },
    reminders: {
      title: 'Lembretes',
      /** html */
      desc: 'Com o lumi aberto numa aba, lembretes <kbd>(@data hora)</kbd> do livro aparecem como aviso (e notificação do sistema, se você permitir ao criar o primeiro lembrete). Desligado, nada é agendado.',
    },
    favicons: {
      title: 'Mostrar ícones de sites nos links',
      desc: 'Links externos mostram o ícone do site, buscado pelo seu servidor lumi (o navegador nunca acessa o site). Desligado, um globo.',
    },
    openIn: {
      title: 'Abrir uma nota mostra',
      /** html */
      desc: 'O que <kbd>⏎</kbd> numa nota abre.',
      reading: 'Leitura',
      editor: 'Editor',
    },
    prose: {
      title: 'Fonte do texto',
      desc: 'Tipo de letra da leitura e do modo Ao vivo. O modo Fonte é sempre monoespaçado.',
      sans: 'Sem serifa',
      serif: 'Serifa',
      mono: 'Mono',
    },
    readingWidth: {
      title: 'Largura de leitura',
      desc: 'Coluna de texto da leitura, do Ao vivo e da prévia ao lado. Total ocupa o painel.',
      narrow: 'Estreita',
      medium: 'Média',
      wide: 'Larga',
      full: 'Total',
    },
    density: {
      title: 'Densidade',
      desc: 'Altura das linhas no explorador e nas listas.',
      comfortable: 'Confortável',
      compact: 'Compacto',
    },
    fontSize: { title: 'Tamanho do texto', desc: 'Tamanho do texto do editor.' },
    readable: { title: 'Linhas com largura legível', desc: 'Mantém a coluna de texto com cerca de 70 caracteres.' },
    wrap: { title: 'Quebrar linhas longas' },
    lineNumbers: { title: 'Números de linha' },
    relative: {
      title: 'Números de linha relativos',
      /** html */
      desc: 'Distância até a linha do cursor, para movimentos como <kbd>5j</kbd>.',
    },
    numbersInLive: { title: 'Números de linha no Ao vivo', desc: 'Mostra os números (ou as distâncias relativas) também no modo Ao vivo, não só no Fonte.' },
    tabSize: { title: 'Tamanho da tabulação', desc: 'Espaços por nível de recuo.' },
  },
  vim: {
    title: 'Vim',
    on: { title: 'Teclas do vim', desc: 'Edição modal no editor de notas. O .vimrc abaixo só vale com isto ligado.' },
    escape: {
      title: 'Sair do modo inserção com',
      /** html */
      desc: 'Digite estas duas letras rápido no modo inserção para valer como <kbd>Esc</kbd>. A primeira letra sozinha continua digitando normalmente.',
      remove: 'Remover {seq}',
      custom: 'outra…',
      customLabel: 'Sequência de escape personalizada',
      dup: '“{seq}” já está mapeada.',
      max: 'No máximo {n} sequências.',
    },
    timeout: { title: 'Tempo da sequência', desc: 'Quanto tempo a segunda tecla pode levar.', label: 'Tempo da sequência de escape' },
    vimrc: {
      /** html */
      desc: 'Um subconjunto seguro, lido — nunca executado: <code>map</code>/<code>nnoremap</code>/<code>inoremap</code>/<code>vnoremap</code>/<code>unmap</code>…, <code>let mapleader</code>, <code>set number relativenumber wrap tabstop shiftwidth expandtab</code> e <code>" comentários</code>. Mapeie para comandos <code>:ex</code> como <code>:w</code>, <code>:q</code>, <code>:link</code>, <code>:preview</code>. Vale ao salvar; guardado neste aparelho.',
      maps: { one: '{n} mapeamento', other: '{n} mapeamentos' },
      leader: 'leader',
      errors: { one: '{n} erro', other: '{n} erros' },
      unsupported: '{n} sem suporte',
      example: 'Inserir exemplo',
      revert: 'Reverter',
      apply: 'Aplicar',
      applied: 'Aplicado',
      line: 'linha {n}',
      effective: 'Mapeamentos em vigor',
    },
    quick: {
      title: 'Mapeamentos rápidos',
      desc: 'Mapeamentos avulsos sem escrever um vimrc.',
      remove: 'Remover o mapeamento {lhs}',
      mode: 'Modo',
      keys: 'Teclas',
      mapsTo: 'Mapeia para',
      add: 'Adicionar',
      invalid: 'Os dois lados são obrigatórios (até 32 caracteres); lhs de comando ex (“:…”) não é suportado.',
      max: 'No máximo {n} mapeamentos.',
    },
    overridden: 'Definido pelo seu .vimrc enquanto o vim está ligado',
  },
  appearance: {
    title: 'Aparência',
    theme: { title: 'Tema', desc: 'Automático segue o modo claro/escuro do sistema.' },
    modes: { auto: 'automático', dark: 'escuro', light: 'claro' },
    kindTones: { title: 'Cores por tipo', desc: 'Ícones de notas, issues e pastas com a cor do tipo.' },
    linkKindIcons: { title: 'Ícones nos links internos', desc: 'Mostra o tipo do destino antes do link.' },
    darkTheme: 'Tema escuro',
    lightTheme: 'Tema claro',
    legend: {
      title: 'Legenda de comandos',
      /** html */
      desc: 'Uma faixa de uma linha acima da barra de status com as teclas do que você está fazendo agora (explorador, leitura, vim normal/inserção/visual), e as continuações depois de <kbd>g</kbd>, <kbd>z</kbd> ou do leader.',
    },
    noteProps: {
      title: 'Propriedades da nota',
      desc: 'Abertas, as propriedades de uma nota ficam no lugar da linha (Linha) ou numa coluna à direita quando a nota inteira é larga (Lateral).',
      line: 'Linha',
      lateral: 'Lateral',
    },
    divider: {
      title: 'Divisor',
      /** html */
      desc: 'Como uma régua <code>---</code> aparece nas notas. Linha: um traço fino e calmo. Gradiente: uma linha colorida que esmaece nos tons de destaque do tema.',
      line: 'Linha',
      gradient: 'Gradiente',
    },
    motion: {
      title: 'Movimento',
      desc: 'Completo: cada resposta se move com molas de verdade. Suave: a mesma coreografia com menos deslocamento e sem ultrapassar. Reduzido: as mudanças são instantâneas (sempre, quando o sistema pede movimento reduzido).',
      full: 'Completo',
      soft: 'Suave',
      reduced: 'Reduzido',
    },
  },
  keys: {
    title: 'Teclas',
    legend: {
      title: 'Mostrar a legenda de comandos',
      /** html */
      desc: 'Aperte <kbd>?</kbd> em qualquer lugar para o mapa completo. As configurações abrem com <kbd>,</kbd> fora de campos de texto, <kbd>:settings</kbd> no editor, ou pela paleta de comandos.',
    },
    paneNav: {
      title: 'Ctrl-h/j/k/l move entre painéis',
      /** html */
      desc: 'Painéis de notas, o editor e a prévia ao lado, como janelas do vim ou o vim-tmux-navigator. No editor, só em Normal/Visual; Inserção mantém <kbd>Ctrl-h</kbd> apagar e <kbd>Ctrl-j</kbd> nova linha. <kbd>Ctrl-w h/j/k/l/w/p</kbd> sempre funcionam, e os mapeamentos do seu .vimrc para essas teclas têm prioridade.',
    },
    previewCursor: {
      title: 'Voltar da prévia move o cursor',
      /** html */
      desc: 'Sair da prévia ao lado pelo teclado (<kbd>q</kbd>, <kbd>Esc</kbd>, <kbd>Ctrl-h</kbd>) põe o cursor do editor na linha da fonte que está no topo da prévia.',
    },
    hover: {
      title: 'Prévia de links ao passar o mouse',
      /** html */
      desc: 'Parar o ponteiro sobre um link de nota por um instante mostra um cartão com o começo da nota. <kbd>K</kbd> num link abre o mesmo cartão pelo teclado; links externos só mostram o endereço (nada é buscado).',
    },
  },
  storage: {
    title: 'Offline e armazenamento',
    used: { title: 'Espaço usado neste aparelho', desc: 'Cópias offline das notas abertas, listas de notas em cache e configurações, só neste navegador.' },
    usedValue: '{used} de {quota}',
    keep: {
      title: 'Manter os dados offline',
      persisted: 'O navegador não vai descartar as cópias offline do lumi quando faltar espaço.',
      ask: 'Pede ao navegador para não descartar as cópias offline quando o espaço acabar.',
      persistent: 'persistente',
      make: 'Tornar persistente',
    },
    pending: { title: 'Pendentes em {book}', desc: 'Notas editadas offline que ainda não chegaram ao servidor.' },
    conflicts: { title: 'Cópias de conflito', desc: 'Texto local que não pôde ser mesclado (nota apagada, outra versão). Nunca é mesclado em silêncio.', download: 'Baixar todas' },
  },
  account: {
    title: 'Conta',
    remembered: ' · lembrada',
    tabOnly: ' · só nesta aba',
    signIn: 'Entrar',
    signedIn: 'conectada',
    books: {
      title: 'Livros e contas',
      desc: SERVER_LOCKED ? 'Adicione uma conta, saia de uma conta neste navegador (com uma exportação do texto não enviado), gerencie livros.' : 'Adicione um servidor, saia de uma conta neste navegador (com uma exportação do texto não enviado), gerencie livros.',
      addServer: SERVER_LOCKED ? 'Adicionar conta' : 'Adicionar servidor',
      openBooks: 'Abrir livros',
    },
  },
  // S2: the one settings screen (SPEC-SETTINGS §7). Row labels and help
  // come from the registry (lumi-spec), not from here.
  screen: {
    sectionCount: '{label} · {n}',
    nonDefault: 'Diferente do padrão',
    source: { default: 'padrão', device: 'dispositivo', book: 'livro' },
    sourceTitle: 'Origem do valor: {source}',
    bookRow: 'Nas configurações do livro',
    accounts: 'Contas',
    books: 'Livros',
    current: 'atual',
    expired: 'expirada',
    open: 'aberto',
    at: SERVER_LOCKED ? '@{user}' : '@{user} em {server}',
    device: 'Este aparelho',
    backTo: 'Voltar para {name}',
    backHome: 'Voltar ao Início',
    goto: 'Ir para',
    run: 'Executar',
    edit: 'Editar',
    on: 'ligado',
    off: 'desligado',
    stepperHint: 'h/l ajustar · H/L ±10 · Enter ok',
    unknown: 'Configuração desconhecida.',
    noBookOpen: 'Abra um livro para ver as configurações dele.',
    resetRow: 'Restaurar o padrão',
    resetSection: 'Restaurar a seção',
    drop: {
      edits: 'Descartar as edições que não foram salvas neste livro?',
      token: 'O que está na tela só aparece uma vez. Sair mesmo assim?',
      yes: 'Descartar e sair',
    },
    confirmRow: 'Restaurar “{label}” ao padrão?',
    confirmSection: {
      one: 'Restaurar {n} opção de {section} ao padrão?',
      other: 'Restaurar {n} opções de {section} ao padrão?',
    },
    confirmKeys: 'y confirma · n cancela',
    yes: 'Restaurar',
    no: 'Cancelar',
    nothingToReset: 'Nada para restaurar: já está no padrão.',
    nothingToUndo: 'Nada para desfazer.',
    nothingToRedo: 'Nada para refazer.',
    undone: 'Desfeito: {label}',
    redone: 'Refeito: {label}',
    rejected: 'Valor recusado: {label}',
    scopeDevice: 'Só há o escopo deste dispositivo por enquanto.',
    legend: {
      options: 'l alterar · u desfazer · R padrão · / buscar · f dicas · Tab escopo',
      sections: 'l entrar · j/k mover · R restaurar seção · / buscar · f dicas · Esc voltar',
      book: '[ ] aba · j/k mover · l entrar · h lista · / buscar · f dicas · Esc voltar',
      entries: 'l entrar · j/k mover · / buscar · f dicas · Esc voltar',
      entry: 'j/k mover · Enter abrir · h lista · / buscar · f dicas · Esc voltar',
      place: 'Enter abrir · j/k mover · h lista · / buscar · f dicas · Esc limpar',
      stepper: 'h/l ajustar · H/L ±10 · Enter ok · Esc cancelar',
      confirm: 'y confirma · n cancela',
    },
    about: {
      version: 'Registro de configurações',
      versionValue: 'registro {registry}, versão {version}',
      noTelemetry: 'O lumi não envia telemetria.',
      themes: 'Créditos dos temas',
      themesDesc: 'As paletas clássicas são de outros projetos, usadas sob a licença de cada um.',
      credits: 'Créditos',
      licenses: 'Licenças',
      keymap: 'Mapa de teclas',
    },
    privacy: { note: 'Nada sai deste aparelho além do que você ativa: favicons passam pelo seu servidor e não há telemetria.' },
    palette: { prefix: 'Ajustes: {label}', withValue: '{label} · {value}' },
    values: {
      auto: 'Automático',
      'pt-BR': 'Português (Brasil)',
      en: 'English',
      reader: 'Leitura',
      source: 'Fonte',
      live: 'Ao vivo',
      home: 'Início',
      last: 'Última nota',
      root: 'Raiz',
      'last-folder': 'Última pasta',
      'last-note': 'Última nota',
      dark: 'Escuro',
      light: 'Claro',
      comfortable: 'Confortável',
      compact: 'Compacta',
      narrow: 'Estreita',
      medium: 'Média',
      wide: 'Larga',
      full: 'Total',
      'motion=full': 'Completo',
      soft: 'Suave',
      reduced: 'Reduzido',
      sans: 'Sem serifa',
      serif: 'Serifada',
      mono: 'Monoespaçada',
      line: 'Linha',
      gradient: 'Gradiente',
      markdown: 'Markdown',
      wiki: 'Wiki',
      vim: 'Vim',
      standard: 'Padrão',
    },
  },
};

export default namespace('settings', messages);
