// pt-BR source catalog: the keymap reference (the `?` overlay and Settings → Keys).
// SPEC-KEYMAP command labels live in commands.ts.
import { SERVER_LOCKED } from '../../fixed-server.ts';
import { namespace } from '../core.svelte.ts';

export const messages = {
  /** The `?` overlay and Settings → Keys (lib/keymap-help.ts): section title and [keys, what] rows.
   *  Keys stay as written unless they hold words ("click", "drag a note"). */
  help: {
    explorer: {
      title: "Explorador (flutuante — a única navegação)",
      rows: [
        ["-  ⟨leader⟩e  :explore", "abrir nesta nota"],
        ["Botão do explorador  space", "abrir com o mouse / a paleta"],
        ["j k  ↓ ↑", "mover"],
        ["h  ←  ⌫", "pasta acima (na raiz: Livros)"],
        ["l  →", "entrar na pasta / abrir"],
        ["⏎", "abrir neste painel"],
        ["⌃v  ⌃s", "abrir em divisão à direita / abaixo"],
        ["gg  G  ⌃d ⌃u  5j", "pular, página, contagem"],
        ["H  L", "histórico de pastas"],
        ["~  gh  zh", "raiz do livro"],
        ["/  n N", "filtrar, próximo / anterior"],
        ["e", "editar a nota sob o cursor"],
        ["f  ⇧F10", "dicas, menu de contexto"],
        ["Esc  q  clique fora", "fechar"],
      ],
    },
    files: {
      title: "Arquivos (no explorador)",
      rows: [
        ["a", "nova nota (a/b/nome, pasta/)"],
        ["r", "renomear / mover (pasta/nome)"],
        ["d", "apagar (confirma com y)"],
        ["y  p", "copiar / colar uma cópia"],
        ["arrastar nota → pasta", "move a nota para lá"],
        [".", "mostrar ocultos"],
        ["s", "estilo da pasta: cor e ícone"],
        ["zp", "coluna de prévia"],
        ["R", "atualizar"],
      ],
    },
    books: {
      title: "Livros",
      rows: [
        ["gb  botão do livro", "Livros: todos os livros, por conta"],
        ["j k  3j  gg G  ⌃d ⌃u", "mover, contagem, topo / fim, meia página"],
        ["⏎  l", "abrir o livro sob o cursor"],
        ["/  n N  Esc", "filtrar livros, próximo / anterior, limpar"],
        ["h", SERVER_LOCKED ? "Contas (só com 3+ contas)" : "Contas e servidores (só com 3+ contas)"],
        ["[  ]", "livro anterior / próximo"],
        ["g1–9  ⌃⌘1–9", "livro pelo número"],
      ],
    },
    home: {
      title: "Início",
      rows: [
        ["Space g h  :inicio", "voltar ao Início (Esc num livro sem nota aberta)"],
        ["Space u", "trocar de conta (na lista: x sai da conta)"],
        ["j k  3j  gg G  ⌃d ⌃u", "mover, contagem, topo / fim, meia página"],
        ["Tab  ⇧Tab", "próxima / anterior seção (Hoje, Recentes, Livros, Ações)"],
        ["⏎  l  e", "abrir (numa ação: executa)"],
        ["o", "abrir a nota em divisão, ao lado da nota do livro"],
        ["m  ⇧F10", "menu do item: abrir ao lado, reagendar, status, transformar em nota"],
        ["x", "concluir o item de Hoje"],
        ["gS", "status da tarefa de Hoje"],
        ["f  F", "dicas: tudo o que dá para clicar, por letras"],
        ["/  n N", "filtrar as quatro seções, próximo / anterior"],
        ["h  Esc", "limpar o filtro, depois o livro de Recentes; Esc depois volta ao livro aberto"],
        ["b", "Recentes: todos os livros → um livro → … (num livro: só ele)"],
        ["gb  g1–9", "seção Livros, abrir o livro n"],
        ["r", "atualizar"],
      ],
    },
    note: {
      title: "Nota",
      rows: [
        ["i  e  ⌘E", "editar (vim)"],
        ["j k  d u  f b", "rolar"],
        ["gg  G", "início / fim"],
        ["-  h", "explorador nesta nota"],
        ["a  r", "nova / renomear (no explorador)"],
        ["H  L", "nota anterior / seguinte"],
        ["q", "fechar (volta à página do livro)"],
        ["y", "copiar o texto da nota"],
      ],
    },
    links: {
      title: "Links",
      rows: [
        ["gf  ⏎  clique", "seguir neste painel"],
        ["⌃w f  ⌃w ⏎  ⌘-clique", "seguir numa divisão (à direita)"],
        ["⌃w F  ⇧⌘-clique", "seguir numa divisão (abaixo)"],
        ["K  passar o mouse", "cartão de prévia"],
        ["j k  ⏎  Esc", "cartão: rolar, abrir, fechar"],
      ],
    },
    editor: {
      title: "Editor",
      rows: [
        ["[[  ](", "ligar uma nota"],
        ["⌘K  :link  ⟨leader⟩l", "assistente de link"],
        ["⌘V na seleção", "URL → [texto](url)"],
        [":q  :wq  ⌘E", "sair do editor"],
        ["⌘⇧E  :preview", "ao vivo / fonte"],
        [":settings", "ajustes"],
      ],
    },
    structured: {
      title: "Modos de canvas e quadro",
      rows: [
        ["(abre em) Leitura", "olhar e navegar — sem mudar o texto"],
        ["e  i  ⌘E  o seletor", "Edição: o canvas / quadro interativo"],
        ["Esc  q  ⌘E", "volta à Leitura (nada selecionado)"],
        ["Fonte", "o JSON / markdown cru no editor"],
        ["-", "o explorador — em todos os modos, canvas e quadro também"],
        ["h j k l  Tab", "canvas: mover a vista, próximo nó"],
        ["+ =  zi  ⌘+   /   _  zo  ⌘-", "canvas: aproximar / afastar"],
        ["0  zf", "canvas: enquadrar"],
        ["⏎  gf  ⌃w f", "canvas: abrir o nó (aqui / divisão)"],
        ["a f  H J K L  d  c1-6  u", "canvas Edição: adicionar, mover, apagar, cor, desfazer"],
        ["h l  j k  ⏎  /", "quadro: coluna, cartão, seguir link, filtrar"],
        ["H L J  ⇧setas  x gt  arrastar", "quadro também na Leitura: mover cartão, concluir (um passo de desfazer cada)"],
        ["H L J K  a o A  x  dd", "quadro Edição: mover, novo cartão/coluna, concluir, apagar"],
      ],
    },
    panes: {
      title: "Painéis",
      rows: [
        ["⌃h ⌃j ⌃k ⌃l", "painel à esquerda / abaixo / acima / à direita"],
        ["⌃w h j k l", "o mesmo, teclas de janela do vim"],
        ["⌃w w  ⌃w p", "próximo / anterior painel"],
        ["⌃w v  :vsplit [nota]", "dividir à direita"],
        ["⌃w s  :split [nota]", "dividir abaixo"],
        ["⌃w q  :q  :close", "fechar painel"],
        ["⌃w o  :only", "manter só este painel"],
        ["⌃w z  :zoom", "ampliar o painel para a área de notas, e voltar"],
        ["⌃w =", "tamanhos iguais"],
        ["⌃w < > + -", "redimensionar (ou arrastar o divisor)"],
        ["clique", "focar um painel (o clique ainda age)"],
        ["duplo clique no cabeçalho", "ampliar / restaurar"],
        ["arrastar nota à borda do painel", "dividir ali (do explorador)"],
      ],
    },
    preview: {
      title: "Prévia dividida",
      rows: [
        ["⌃l  ⌃w l", "ler a prévia"],
        ["j k  d u", "rolar"],
        ["{ }  [[ ]]", "título anterior / próximo"],
        ["gg  G", "início / fim"],
        ["/  n N", "buscar, próxima / anterior"],
        ["f", "dicas: links, tarefas, copiar"],
        ["⏎", "abrir o link focado"],
        ["y", "copiar seleção / nota"],
        ["q  Esc  ⌃h", "voltar ao editor"],
      ],
    },
    app: {
      title: "App",
      rows: [
        ["space  ⌘K", "paleta de comandos"],
        ["space ;", "linha de comando (: é só do vim)"],
        ["space n n  n c  n k", "nova nota / canvas / quadro (kanban)"],
        [",", "ajustes"],
        ["Space b", "configurações do livro aberto"],
        ["?", "esta ajuda"],
        ["Space g h  :inicio", "Início: hoje, recentes e livros de todas as contas"],
        ["Space u", "trocar de conta (na lista: x sai da conta)"],
        ["Space d a  :agenda", "Agenda: atrasadas, hoje, amanhã, próximos 7 dias"],
        ["Space d c  :calendario", "Calendário: mês / semana, arrastar reagenda"],
        ["Space d h  Space n d  :hoje", "a nota de hoje (criada pelo modelo do livro)"],
        ["Space n t", "nova nota a partir de modelo (a regra da pasta nomeia)"],
        ["Space i t", "inserir modelo no cursor (editor)"],
        ["Space t n  Space t t", "tarefa do cursor vira nota / marcar tarefa (editor)"],
        ["⟨leader⟩z  :zen", "Modo zen: sem barras; aponte para o canto superior esquerdo para revelar"],
      ],
    },
  },
};

const t = namespace('keymap', messages);
export default t;

