# Agenda e datas

O lumi lê as datas que o Obsidian já usa (plugin **Tasks**, **Dataview**, **Kanban**, **Reminder** e o frontmatter) e junta tudo numa **agenda**, num **calendário**, no **Início** e nas **notas do dia**. Hoje, para os exemplos abaixo, é **03/12/2026** (fuso do livro: America/Sao_Paulo).

## Onde ver

| | Web e Mac | Terminal |
|:--|:--|:--|
| Agenda (Atrasadas, Hoje, Amanhã, Próximos 7 dias, Mais tarde) | `Space d a` · `:agenda` | `lumi agenda --book exemplos --days 14` |
| Calendário (mês / semana; arraste para remarcar) | `Space d c` · `:calendario` | — |
| Nota de hoje | `Space d h` (ou `Space n d`) · `:hoje` | `lumi daily --book exemplos` |
| Início (Hoje + atrasadas de todos os livros) | `Space g h` · `:inicio` | `lumi` |
| Lembretes que vencem | notificação | `lumi agenda --watch` · `lumi remind list` |

Na agenda, no calendário e no Início, clique direito num item (ou `m` na agenda) para **Abrir**, **Abrir ao lado** ou **Transformar em nota**. `x` conclui.

## Atrasadas

- [ ] Renovar o domínio 📅 2026-11-30
- [!] Pagar o boleto do servidor 📅 2026-12-01 ⏫

## Hoje

- [ ] Entregar o relatório 📅 2026-12-03 ⏫
- [ ] Ligar para o contador 📅 2026-12-03 (@2026-12-03 15:30)
- [/] Escrever o artigo do blog 📅 2026-12-03
- [ ] Tomar o remédio (@2026-12-03 21:00)

## Amanhã

- [ ] Revisar o contrato 📅 2026-12-04 (@2026-12-04 09:30)
- [ ] Backup semanal 📅 2026-12-04 🔁 every week

## Próximos dias

- [ ] Reunião de planejamento 🛫 2026-12-07 📅 2026-12-09
- [ ] Agendada (⏳ é "quando vou fazer") ⏳ 2026-12-08
- [ ] Estilo Dataview entre colchetes [due:: 2026-12-10]
- [ ] Dataview com hora [due:: 2026-12-09 14:00]
- [ ] Academia 📅 2026-12-07 🔁 every monday, wednesday, friday
- [ ] Escolher o presente de fim de ano 📅 2026-12-20

## Mais tarde

- [ ] Pagar a conta de luz 📅 2026-12-15 🔁 every month
- [ ] Planejar 2027 📅 2026-12-28 🔼

## Repetição

Concluir uma tarefa com `🔁` cria a **próxima** logo acima, no mesmo desfazer. Com `when done`, a próxima conta a partir do dia em que você concluiu:

- [ ] Regar as plantas 📅 2026-12-06 🔁 every 3 days when done
- [x] Regar as plantas 📅 2026-12-02 🔁 every 3 days when done

Regras aceitas: `every day|week|month|year`, `every 3 days`, `every weekday`, `every monday, friday`, cada uma com `when done` opcional.

## Feitas e canceladas

- [x] Já feita 📅 2026-12-01 ✅ 2026-12-01
- [-] Viagem cancelada 📅 2026-12-05 ❌ 2026-12-02

Concluídas e canceladas saem da agenda (a agenda tem o filtro *mostrar concluídas*).

## Todos os formatos de data

| Escrito | Significa | De onde vem |
|:--|:--|:--|
| `📅 2026-12-10` | prazo | Tasks |
| `⏳ 2026-12-08` | agendado | Tasks |
| `🛫 2026-12-01` | início | Tasks |
| `➕` `✅` `❌` + data | criada / concluída / cancelada | Tasks |
| `🔁 every week` | repetição | Tasks |
| `🔺` `⏫` `🔼` `🔽` `⏬` | prioridade | Tasks |
| `[due:: 2026-12-10]`, `due:: 2026-12-10` no fim da linha | prazo (e `scheduled`, `start`, `remind`…) | Dataview |
| `@{2026-12-10}` e `@@{14:00}` | prazo e horário de cartão | Kanban |
| `(@2026-12-10 09:00)` | lembrete (sem hora = 09:00) | Reminder |
| frontmatter `due`, `scheduled`, `start`, `end`, `date`, `remind`, `recurrence` | datas da nota inteira | lumi |

Ao escrever, o lumi usa uma forma canônica por lugar (emoji nas notas, `@{}` nos cartões) e **mantém a forma** de um token que já existe.

## Datas na nota inteira (frontmatter)

O [Workshop de markdown](<Workshop de markdown.md>) tem `start`, `end` e `remind` no frontmatter: aparece como um evento de dois dias na agenda e no calendário. Na [reunião de kickoff](<../Reuniões/2026-12-03 Kickoff do Lumi App.md>), a tarefa *Investigar lentidão no sync* virou nota (`Space t n` ou `lumi task promote`); como a nota e a tarefa têm o mesmo prazo, a agenda mostra só a tarefa, com **↗ abrir nota**.

## Mudar uma data

- **Web/Mac:** arraste no calendário, ou use o menu do item.
- **Terminal:** `lumi date set exemplos/<nota> prazo amanhã --match "texto"` (aceita `hoje`, `amanhã`, `ontem`, `+3d`, `25/12`, ISO; campos `prazo`, `agendado`, `início`, `fim`, `hora`, `lembrete`, `repetir`).

## Kanban e canvas

Os cartões do [Quadro do projeto](<../Quadros/Quadro do projeto.md>) com `@{data}` e os cartões dos [sprints](<../Projetos/Lumi App/sprints/Sprint 2 · Sync.md>) entram na agenda e no calendário. Nós de texto com data no canvas [Mapa](<../Projetos/Mapa.canvas>) também; o canvas [Linha do tempo](<../Mapas/Linha do tempo.canvas>) foi organizado pelo botão **Linha do tempo** (`canvas.layout` *timeline*).

## Notas do dia

Configurações do livro → **Calendário**: pasta `Diário`, formato `YYYY-MM-DD` e modelo [Diário](<../Modelos/Diário.md>). Veja [hoje](<../Diário/2026-12-03.md>) e [ontem](<../Diário/2026-12-02.md>).

## Lembretes

Um lembrete é `(@AAAA-MM-DD HH:MM)`. No Mac vira notificação do sistema (com **Concluir** e **Adiar**); na web aparece enquanto a aba estiver aberta; no terminal, `lumi agenda --watch` avisa com um bipe.

## Calendário externo (ICS)

Configurações do livro → **Calendário** → *Assinaturas*: crie um link e cole no Apple Calendar, no Google Agenda ou no Outlook (`webcal://…`). No terminal: `lumi calendar token create --book exemplos --name "Meu calendário"`.

- Só **título e data** saem do lumi (nada do texto, tags ou pessoas — LGPD).
- O link é secreto, só leitura e pode ser revogado a qualquer momento (`lumi calendar token revoke <id>`).
- Repetições viram `RRULE` e lembretes viram alarmes.
