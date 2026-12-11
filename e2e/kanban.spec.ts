// Kanban end to end (owner 2026-12-01: "o kanban não consegui testar"):
// a board is created from the keyboard (Space n k → the explorer's board
// prompt), opens as a Board, and every edit (add, move by key and by
// drag, toggle, edit) lands in the note text as ranged edits while the
// plugin's settings block survives. Board ⇄ Source switch included.
import type { Page } from '@playwright/test';
import { test, expect, seed, signIn } from './fixtures.ts';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BOARD = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/perf/fixtures/exemplos/Quadro do projeto.md'), 'utf8');

/** A fresh copy of the owner's example board (the mock is shared per worker). */
async function freshBoard(page: Page): Promise<string> {
  const title = `Quadro ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const r = await page.request.post('/api/vaults/v1/notes', { data: { title, body: BOARD, frontmatter: { 'kanban-plugin': 'board', 'lumi-wip': { Fazendo: 2 } } } });
  return ((await r.json()) as { id: string }).id;
}

async function noteBody(page: Page, id: string): Promise<string> {
  const r = await page.request.get(`/api/vaults/v1/notes/${id}/content`);
  return ((await r.json()) as { body: string }).body;
}

async function lanes(page: Page): Promise<string[][]> {
  return page.locator('.kb-lane').evaluateAll((ls) =>
    ls.map((l) => [...l.querySelectorAll('.kb-card')].map((c) => (c.textContent ?? '').trim())),
  );
}

test('Space n k creates a board; add, move, toggle, edit and Source all work', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  await page.goto('/');
  await signIn(page);
  // Esc leaves Início for the book, whose calm home brings the explorer up.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('floating-explorer')).toBeVisible();

  // Space n k → the explorer opens its prompt in board mode.
  await page.keyboard.press(' ');
  await expect(page.getByTestId('palette')).toBeVisible();
  await page.keyboard.type('nk');
  await expect(page.getByTestId('palette')).toBeHidden();
  const fx = page.getByTestId('floating-explorer');
  await expect(fx.getByText('nome do quadro · a/b/nome')).toBeVisible();
  await page.keyboard.type('Quadro E2E');
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await page.request.get('/api/vaults/v1/notes/quadro-e2e/content')).ok()).toBe(true);
  const content = await (await page.request.get('/api/vaults/v1/notes/quadro-e2e/content')).json();
  expect(content.frontmatter).toEqual({ 'kanban-plugin': 'board' });
  expect(content.body).toMatch(/^## A fazer\n/);

  // The board mounts under the explorer without stealing its keys: Esc
  // closes the explorer and the board takes the keyboard.
  await expect(page.locator('.kb-lane-title')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(fx).toBeHidden();
  await expect(page.locator('.kb-lane-title')).toHaveText(['A fazer', 'Fazendo', 'Feito']);
  const bar = page.locator('.kb-bar');
  await expect(bar.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();

  // Edit mode: add two cards.
  await page.keyboard.press('e');
  // Quick add keeps the composer open for the next card; Esc closes it.
  await page.keyboard.press('a');
  for (const t of ['Primeiro', 'Segundo']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
  await expect.poll(() => lanes(page)).toEqual([['Primeiro', 'Segundo'], [], []]);

  // k then L: "Primeiro" moves to Fazendo; x toggles it.
  await page.keyboard.press('k');
  await page.keyboard.press('L');
  await page.keyboard.press('x');
  await expect.poll(() => noteBody(page, 'quadro-e2e')).toContain('## Fazendo\n\n- [x] Primeiro\n');

  // Mouse: drag "Segundo" onto Feito.
  const card = page.locator('.kb-card').filter({ hasText: 'Segundo' });
  const a = (await card.boundingBox())!;
  const b = (await page.locator('.kb-lane').nth(2).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x + b.width / 2 - a.x - a.width / 2) * i) / 12, a.y + a.height / 2 + 20 * (i / 12));
  await page.mouse.up();
  await expect.poll(() => lanes(page)).toEqual([[], ['Primeiro'], ['Segundo']]);

  // Edit a card's text, then the text has it; settings survive. Enter
  // opens the card panel on its rows (SPEC-QUADRO-VIVO §11); the title
  // is edited in place.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('kanban-card-detail')).toBeVisible();
  await page.getByTestId('kanban-detail-title').click();
  await expect(page.getByTestId('kanban-detail-title')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' editado');
  await page.keyboard.press('Enter');
  await expect.poll(() => noteBody(page, 'quadro-e2e')).toContain('- [ ] Segundo editado');
  expect(await noteBody(page, 'quadro-e2e')).toMatch(/%% kanban:settings\n```\n\{"kanban-plugin":"board"\}\n```\n%%$/);

  // Board ⇄ Source.
  await bar.getByRole('button', { name: 'Fonte', exact: true }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.getByRole('button', { name: 'Quadro', exact: true }).first().click();
  await expect(page.locator('.kb-lane')).toHaveCount(3);
});

// #21 (owner 2026-12-02: dragging a card "trava"): a drag must always
// end — on a release the page never saw (the next move has no button
// down), a window blur, Esc or pointercancel — and the press must not
// start the browser's own text selection / native drag.
test('a card drag always ends: missed release, blur, Esc, native drag (#21)', async ({ page }) => {
  await seed(page, { motion: 'full' });
  const id = await freshBoard(page);
  await page.goto('/');
  await signIn(page);
  await page.goto(`/#/b/v1/n/${id}`);
  await expect(page.locator('.kb-lane')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  await expect(page.locator('.kb-add').first()).toBeEnabled();
  const ghost = page.getByTestId('kanban-ghost');
  const lane = (i: number) => page.locator('.kb-lane').nth(i);

  /** Presses on a card and drags it over lane `to` (no release). */
  async function lift(text: string, to: number): Promise<{ x: number; y: number }> {
    const card = page.locator('.kb-card').filter({ hasText: text }).first();
    // Wait until the card rests (no settle / FLIP in flight, no view
    // transition over the page) and is what the pointer would hit.
    let a = (await card.boundingBox())!;
    await expect
      .poll(async () => {
        const b = (await card.boundingBox())!;
        const still = Math.abs(b.x - a.x) < 0.5 && Math.abs(b.y - a.y) < 0.5;
        a = b;
        return still && (await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.kb-card'), { x: b.x + 40, y: b.y + 12 }));
      })
      .toBe(true);
    const b = (await lane(to).boundingBox())!;
    await page.mouse.move(a.x + 40, a.y + 12);
    await page.mouse.down();
    const x = b.x + b.width / 2;
    const y = b.y + 60;
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + 40 + ((x - a.x - 40) * i) / 8, a.y + 12 + ((y - a.y - 12) * i) / 8);
    await expect(ghost).toBeVisible();
    return { x, y };
  }

  // The press never starts a native drag (it would swallow the release).
  const prevented = await page.locator('.kb-card').first().evaluate((el) => {
    const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(prevented).toBe(true);

  // 1. The release is lost (native drag, outside the window…): the next
  //    move arrives with no button down and drops the card there.
  const at = await lift('Pesquisa com usuários', 1);
  await page.evaluate(({ x, y }) => {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0, clientX: x, clientY: y + 4, bubbles: true }));
  }, at);
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await expect(lane(1).locator('.kb-card').filter({ hasText: 'Pesquisa com usuários' })).toHaveCount(1);
  await expect(page.locator('.kb-card-ph')).toHaveCount(0);

  // 2. The window loses focus mid-drag: the drag is cancelled, nothing moves.
  await lift('Tema escuro', 2);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await expect(lane(1).locator('.kb-card').filter({ hasText: 'Tema escuro' })).toHaveCount(1);

  // 3. Esc cancels; 4. pointercancel cancels.
  await lift('Tema escuro', 3);
  await page.keyboard.press('Escape');
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await lift('Tema escuro', 3);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true })));
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await expect(lane(1).locator('.kb-card').filter({ hasText: 'Tema escuro' })).toHaveCount(1);

  // The board still answers: a real drag lands, and a click opens the card.
  await lift('Tema escuro', 2);
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect(lane(2).locator('.kb-card').filter({ hasText: 'Tema escuro' })).toHaveCount(1);
  await page.locator('.kb-card').filter({ hasText: 'Sincronização offline' }).click();
  await expect(page.getByTestId('kanban-card-detail')).toBeVisible();
});

// Batch 12-03 (owner: "o drag e drop do web não está muito bom, o efeito,
// a responsividade"): the ghost is the card itself (chips and all) and
// sits under the pointer at the grab point, 1:1, wherever it goes; a
// wiggle on a card boundary does not make the slot flicker; the drop
// lands and hands over to the real card, which is visible again.
test('a card drag tracks the pointer 1:1, holds its slot on a wiggle and lands (batch 12-03)', async ({ page }) => {
  await seed(page, { motion: 'full' });
  const id = await freshBoard(page);
  await page.goto('/');
  await signIn(page);
  await page.goto(`/#/b/v1/n/${id}`);
  await expect(page.locator('.kb-lane')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  await expect(page.locator('.kb-add').first()).toBeEnabled();
  const ghost = page.getByTestId('kanban-ghost');
  const card = page.locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' }).first();
  const gx = 50;
  const gy = 14;
  // Wait until the card rests (no settle / FLIP in flight, no view
  // transition over the page after `e`) and is what the pointer would hit.
  let a = (await card.boundingBox())!;
  await expect
    .poll(async () => {
      const b = (await card.boundingBox())!;
      const still = Math.abs(b.x - a.x) < 0.5 && Math.abs(b.y - a.y) < 0.5;
      a = b;
      return still && (await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.kb-card'), { x: b.x + gx, y: b.y + gy }));
    })
    .toBe(true);
  await page.mouse.move(a.x + gx, a.y + gy);
  await page.mouse.down();
  // Below the 4 px threshold nothing lifts.
  await page.mouse.move(a.x + gx + 2, a.y + gy + 1);
  await expect(ghost).toHaveCount(0);
  // Far away (the old ghost drifted by its own scale: tens of px here).
  const tx = 1100;
  const ty = 520;
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + gx + ((tx - a.x - gx) * i) / 12, a.y + gy + ((ty - a.y - gy) * i) / 12);
  await expect(ghost).toBeVisible();
  await expect(ghost.locator('.kb-chip-priority')).toHaveText('P1');
  const grab = () =>
    page.evaluate(({ gx, gy }) => {
      const c = document.querySelector<HTMLElement>('[data-testid=kanban-ghost] .kb-ghost-card')!;
      let i = c.querySelector<HTMLElement>(':scope > i.__grab');
      if (!i) {
        i = document.createElement('i');
        i.className = '__grab';
        const cs = getComputedStyle(c);
        i.style.cssText = `position:absolute;width:0;height:0;left:${gx - parseFloat(cs.borderLeftWidth)}px;top:${gy - parseFloat(cs.borderTopWidth)}px`;
        c.append(i);
      }
      const r = i.getBoundingClientRect();
      return { x: r.left, y: r.top };
    }, { gx, gy });
  await expect.poll(async () => { const g = await grab(); return Math.hypot(g.x - tx, g.y - ty); }).toBeLessThan(1.5);

  // Wiggle across the boundary between the two cards of "Revisão":
  // the slot does not flip back and forth.
  const lane2 = page.locator('.kb-lane').nth(2);
  const cards = lane2.locator('.kb-card:not(.kb-card-ph)');
  const c0 = (await cards.nth(0).boundingBox())!;
  const x2 = c0.x + c0.width / 2;
  const yb = c0.y + c0.height;
  for (let i = 0; i < 4; i++) await page.mouse.move(x2, yb - 10 + i * 3);
  await expect(lane2.locator('.kb-card-ph')).toHaveCount(1);
  const slotOf = () => lane2.locator('.kb-cards > li').evaluateAll((ls) => ls.findIndex((l) => l.classList.contains('kb-card-ph')));
  const before = await slotOf();
  let flips = 0;
  for (let i = 0; i < 16; i++) {
    await page.mouse.move(x2, yb - 10 + ((i % 2) ? 2 : -2));
    if ((await slotOf()) !== before) flips++;
  }
  expect(flips).toBe(0);

  // Drop: the card lands in "Revisão" and is visible (the hand-over unhid it).
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  const landed = lane2.locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' });
  await expect(landed).toHaveCount(1);
  await expect(landed).toHaveCSS('opacity', '1');
  await expect.poll(() => noteBody(page, id)).toMatch(/## Revisão\n\n(.|\n)*Desenhar a tela de login(.|\n)*## Feito/);
});

test('chips, quick add and the card detail panel write card ops (batch 12-02)', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  const id = await freshBoard(page);
  await page.goto('/');
  await signIn(page);
  await page.goto(`/#/b/v1/n/${id}`);
  await expect(page.locator('.kb-lane')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  await expect(page.locator('.kb-add').first()).toBeEnabled();

  // Tokens render as chips; the raw tokens stay in the text only.
  const first = page.locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' });
  await expect(first.locator('.kb-card-body')).toHaveText('Desenhar a tela de login');
  await expect(first.locator('.kb-chip-priority')).toHaveText('P1');
  await expect(first.locator('.kb-chip-est')).toHaveText('3 pts');
  await expect(page.locator('.kb-lane').nth(1).getByTestId('kanban-count')).toHaveText(/\/2$/);

  // Quick add: Enter adds and keeps the composer open; Esc closes.
  await page.locator('.kb-lane').nth(1).getByRole('button', { name: '+ Adicionar cartão' }).click();
  const qa = page.getByTestId('kanban-quick-add');
  await qa.fill('Um @{2026-12-20} #p3');
  await page.keyboard.press('Enter');
  await expect(qa).toBeFocused();
  await qa.fill('Dois');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(qa).toHaveCount(0);
  await expect.poll(() => noteBody(page, id)).toContain('- [ ] Um @{2026-12-20} #p3\n- [ ] Dois\n');

  // Detail panel: title, priority and a tag, each one card op.
  await page.locator('.kb-card').filter({ hasText: 'Dois' }).click();
  const panel = page.getByTestId('kanban-card-detail');
  await expect(panel).toBeVisible();
  const title = page.getByTestId('kanban-detail-title');
  await title.fill('Dois e meio');
  await title.press('Enter');
  await panel.getByRole('button', { name: 'P2' }).click();
  await panel.getByLabel('Adicionar tag').fill('ui');
  await panel.getByLabel('Adicionar tag').press('Enter');
  await expect.poll(() => noteBody(page, id)).toContain('- [ ] Dois e meio #p2 #ui\n');
  // One undo step per field change. Esc leaves the tag field for the
  // panel's rows (SPEC-QUADRO-VIVO §11), a second Esc closes the panel.
  await page.keyboard.press('Escape');
  await expect(panel.getByLabel('Adicionar tag')).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('u');
  await expect.poll(() => noteBody(page, id)).toContain('- [ ] Dois e meio #p2\n');
});

// Flow boards (SPEC-QUADRO-VIVO §3, §4.1, owner v0.4.1): while a card is
// dragged, lanes it cannot reach under `block` dim; a drop there is
// refused (the card flies home, the text is unchanged, a notice says why);
// an in-flow lane takes the card as before.
test('a flow board refuses a drag to a blocked lane and takes an in-flow one', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  const title = `Fluxo ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const r = await page.request.post('/api/vaults/v1/notes', {
    data: { title, body: BOARD, frontmatter: { 'kanban-plugin': 'board', 'lumi-flow': { steps: [['A fazer'], ['Fazendo'], ['Revisão'], ['Feito']], to: { 'A fazer': ['Fazendo'], Fazendo: ['Revisão'], Revisão: ['Feito'] }, policy: 'block' } } },
  });
  const id = ((await r.json()) as { id: string }).id;
  await page.goto('/');
  await signIn(page);
  await page.goto(`/#/b/v1/n/${id}`);
  await expect(page.locator('.kb-lane')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  await expect(page.locator('.kb-add').first()).toBeEnabled();
  await expect(page.locator('.kb-lanes.flow')).toHaveCount(1);
  const card = page.locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' }).first();
  await expect(card).toBeVisible();
  await page.waitForTimeout(400);
  const body0 = await noteBody(page, id);
  const drag = async (lane: number) => {
    const a = (await card.boundingBox())!;
    const t = (await page.locator('.kb-lane').nth(lane).boundingBox())!;
    await page.mouse.move(a.x + 40, a.y + 12);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(a.x + 40 + ((t.x + t.width / 2 - a.x - 40) * i) / 10, a.y + 12 + ((t.y + 60 - a.y - 12) * i) / 10);
    await expect(page.getByTestId('kanban-ghost')).toBeVisible();
  };
  // To "Feito" (not a transition of "A fazer"): dimmed, then refused.
  await drag(3);
  await expect(page.locator('.kb-lane.flow-block')).toHaveCount(2);
  await expect(page.locator('.kb-lane.flow-in')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.kb-notice')).toContainText('bloqueado');
  await expect(page.locator('.kb-lane').nth(0).locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' })).toHaveCount(1);
  expect(await noteBody(page, id)).toBe(body0);
  // To "Fazendo" (the transition): moved.
  await drag(1);
  await page.mouse.up();
  await expect.poll(() => noteBody(page, id)).toMatch(/## Fazendo\n\n(.|\n)*Desenhar a tela de login(.|\n)*## Revisão/);
});
