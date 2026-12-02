# Texto e citações

Parágrafo com **negrito**, *itálico*, ***os dois***, ~~riscado~~, ==marca-texto==, `código` e um [link externo](https://commonmark.org). Uma quebra simples
vira quebra de linha. Tag: #exemplo #lumi/recursos.

## Títulos

### Terceiro nível
#### Quarto nível
##### Quinto nível

## Citações

> Uma citação simples.
> Continua na linha de baixo.

> Citação com autor.
>
> — *Alguém sábio*

> Citação externa
> > com uma citação aninhada
> > > e mais uma

## Callouts

> [!note] Nota
> O tipo mais neutro.

> [!tip] Dica
> Use `[!tip]`, `[!info]`, `[!warning]`…

> [!info]
> Sem título: o título padrão é o nome do tipo.

> [!success] Deu certo
> Tudo sincronizado.

> [!question] Pergunta
> Funciona offline? Sim.

> [!warning] Cuidado
> Isto apaga a nota.

> [!danger] Perigo
> Sem volta.

> [!bug] Bug conhecido
> Descrito aqui.

> [!example] Exemplo
> - lista dentro do callout
> - com **formatação**

> [!quote] Citação
> “A simplicidade é o último grau de sofisticação.”

> [!abstract] Resumo
> TL;DR do documento.

## Toggles (callouts dobráveis)

> [!faq]- Fechado por padrão (clique para abrir)
> Conteúdo escondido até abrir.
>
> Pode ter vários parágrafos, listas e `código`.

> [!tip]+ Aberto por padrão
> Clique no título para recolher.

> [!note]- Toggle com outro toggle dentro
> Nível 1
>
> > [!example]- Abrir o nível 2
> > Conteúdo do nível 2.

## Listas e tarefas

1. Primeiro
2. Segundo
   - sub-item
   - outro sub-item
3. Terceiro

- [ ] Tarefa aberta
- [x] Tarefa feita
- [ ] Tarefa com sub-tarefas
  - [x] parte 1
  - [ ] parte 2

## Tabelas

| Esquerda | Centro | Direita |
|:---------|:------:|--------:|
| maçã     | 3      | R$ 2,50 |
| banana   | 12     | R$ 0,90 |
| uva      | 1      | R$ 7,00 |

## Código

```go
func main() {
	fmt.Println("olá, lumi")
}
```

```ts
const soma = (a: number, b: number) => a + b;
```

## Matemática

Inline: $e^{i\pi} + 1 = 0$, e custa $5 e $10 (isto é texto).

$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$

## Notas de rodapé

O lumi segue o LFM[^1], um dialeto do CommonMark[^cm].

[^1]: Especificado em `docs/SPEC-LFM.md`.
[^cm]: https://commonmark.org

---

Fim. Volte para [[Comece aqui]].
