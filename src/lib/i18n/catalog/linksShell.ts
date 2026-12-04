// pt-BR source catalog: the part of `links` the app shell needs at first paint (the rest stays in `links`, in lazy chunks).
import { namespace } from '../core.svelte.ts';

export const messages = {
  usage: 'uso: :links convert [book]',
};

export default namespace('linksShell', messages);
