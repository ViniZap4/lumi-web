# Painel de administração do lumi

SvelteKit com `adapter-node`, no mesmo desenho do painel do porvia (ADR 0037 de lá). Fala com a API de administração do `lumi-server` (`LUMI_ADMIN_API_URL`, contrato em `server/docs/ADMIN.md`). App separado do cliente web: build, testes e imagem próprios; o cliente em `../src` não muda.

```bash
npm install
LUMI_ADMIN_API_URL=http://127.0.0.1:8081 npm run dev   # http://localhost:5174
npm test && npm run check && npm run build
```

## Modelo de segurança

- **O navegador nunca vê o token.** A entrada tem duas abas. **Usuário** (padrão): nome e senha de uma conta marcada como administradora do servidor (`lumi-server admin grant <usuário>`; o admin do primeiro boot já é); o painel chama `POST /admin/v1/session` e recebe uma sessão `lps_…` de até 12 h. **Token**: cola-se um token `lpa_…` (criado só no terminal: `lumi-server token create painel`), conferido em `GET /admin/v1/status`. Nos dois casos o servidor do painel guarda a credencial **só na memória do processo**, ligada a uma sessão aleatória (256 bits) num cookie `HttpOnly`, `SameSite=Strict`, `Secure` e `__Host-lumi_admin` fora de `localhost`. Validade de 12 h, nunca além da credencial. Reiniciar o painel desloga todo mundo.
- **Toda chamada à API sai do servidor do painel** (BFF). Um XSS no painel não consegue ler o token; só agir dentro da sessão, como qualquer usuário do painel.
- **CSRF:** a proteção de origem dos formulários do Kit (a origem é fixada no build, `ORIGIN`) e o cookie `SameSite=Strict`.
- **CSP estrita** com nonce/hash para o bootstrap do Kit: `default-src 'none'`, `script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`, `form-action 'self'`. Nenhuma origem de terceiros (sem fontes, CDNs ou analytics). Mais `X-Frame-Options`, `nosniff`, `Referrer-Policy: same-origin`, COOP/CORP e `Cache-Control: no-store` em tudo.
- **O primeiro `401` da API encerra a sessão do painel** e volta para a entrada (token expirado ou revogado).
- **Ações destrutivas** pedem digitar o nome do alvo (usuário, slug do cofre, nome do token, slug do cofre da federação), e a ação no servidor confere de novo: o botão desabilitado não é a única barreira. Apagar um usuário dono de cofres (`409 sole_admin_vaults`) mostra os cofres e exige uma segunda confirmação explícita antes de mandar `delete_owned_vaults=true`.
- **Limite de entrada** por IP e, na aba Usuário, também por nome de usuário (backoff curto depois de 5 falhas); token ou nome de usuário malformado nem chega à API. A API tem os próprios limites (por IP e por usuário) e o bloqueio da conta depois de 10 senhas erradas. Toda recusa de usuário e senha tem a mesma mensagem.
- **Origem conferida** em todo pedido que muda algo (não só nos formulários, que o Kit já confere): `Origin` diferente da do painel recebe `403`.
- O IP de quem usa o painel vai para a API em `X-Forwarded-For` (só se for um endereço), para a auditoria e o limite de falhas. Atrás de um proxy, defina `ADDRESS_HEADER=x-forwarded-for` e `XFF_DEPTH=1` (só se o proxy sempre escreve o cabeçalho).
- "Sair" encerra a sessão do painel. Se a entrada foi por usuário e senha, a sessão `lps_` também é revogada no servidor (`DELETE /admin/v1/session`); um token do terminal continua valendo até expirar ou ser revogado na página Tokens.

## O que o painel faz

- **Visão geral** (atualiza a cada 15 s): versão, Go, esquema, latência do banco, tempo no ar; contagens de usuários (desativados e bloqueados), sessões, entradas e falhas de login em 24 h, cofres, notas, armazenamento CRDT, conexões ao vivo, convites e federações; alertas (esquema sujo, migrações pendentes, token perto de expirar, contas bloqueadas, rajada de falhas de login, banco lento); maiores cofres, atividade recente, contas bloqueadas e últimas falhas.
- **Usuários**: busca por nome, filtro por estado, último acesso; criar com senha definida ou **gerada** (mostrada uma vez); na página do usuário, sessões, cofres, atividade e as ações redefinir senha (gerada ou definida), desbloquear, encerrar todas as sessões, desativar/reativar e apagar (LGPD).
- **Sessões**, **Tokens**: listar e encerrar/revogar. Tokens mostra também as sessões de admin abertas com usuário e senha (tipo e conta).
- **Usuários**: marca "admin do servidor" na lista e no detalhe, com o botão para dar ou tirar (o servidor recusa tirar a do último administrador ativo; tirar a própria encerra a sua sessão).
- **Cofres**: busca, tamanho, última mudança; na página do cofre, membros com papéis, convites (revogar), federação (revogar), atividade e apagar.
- **Convites**: todos os links de entrada em cofres (o link nunca aparece: o id é o hash), com revogação.
- **Federações**: estado e mudanças de controle pendentes no lado de origem.
- **Auditoria**: filtros por ação (grupos como `auth.*`), usuário e cofre (nome ou id), período (horário de Brasília) e origem; exportação CSV (até 10 000 linhas, células protegidas contra fórmulas).
- **Tema** e idioma em "Aparência e conta" (`,`). O servidor põe na página só as cores do tema em uso; `/tema/<id>` devolve
  as de outro na troca. As cores vêm do catálogo do spec (`spec/themes/catalog.json`): `node scripts/gen-themes.mjs`
  (par padrão: o do registro de configurações do web) escreve os `themes.gen.ts` e os créditos das paletas (`static/theme-*.txt`), e `node scripts/sync-shared.mjs` traz tipografia, raios, molas, a marca e os
  ícones. Rode os dois quando o catálogo ou `src/` do web mudar e versione o resultado: a imagem do painel não enxerga nada fora de `admin/`.

## Teclado

`g` e uma letra: `g i` visão geral, `g u` usuários, `g s` sessões, `g c` cofres, `g v` convites, `g f` federações, `g t` tokens, `g a` auditoria. Diálogos nativos (`<dialog>`, Esc fecha), link "pular para o conteúdo", foco visível.
