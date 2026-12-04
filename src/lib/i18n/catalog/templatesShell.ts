// pt-BR source catalog: the part of `templates` the app shell needs at first paint (the rest stays in `templates`, in lazy chunks).
import { namespace } from '../core.svelte.ts';

export const messages = {
  readOnlyNew: 'Somente leitura: este livro não aceita novas notas.',
  openToInsert: 'Abra a nota no editor para inserir um modelo.',
  nameRequired: 'Digite um nome para a nota.',
};

export default namespace('templatesShell', messages);
