// pt-BR source catalog: who else is in a canvas, a kanban or a project, and
// what happened when two people moved the same thing.
import { namespace } from '../core.svelte.ts';

export const messages = {
  people: 'Quem está aqui',
  here: '{name} está aqui',
  you: 'Você, em outro lugar',
  someone: 'Alguém',
  moved: {
    after: '{key}: outra pessoa moveu para {to} depois de você',
    before: '{key}: outra pessoa tinha movido para {to}; ficou o seu movimento',
    both: 'Duas pessoas moveram este cartão ao mesmo tempo: há mais de um agora ({to}). Apague o que sobra',
    gone: 'Outra pessoa apagou este cartão enquanto você o movia',
  },
  edited: {
    over: 'Outra pessoa mudou o mesmo trecho deste cartão; ficou o seu texto',
    gone: 'Outra pessoa apagou este cartão; o seu texto está num cartão novo',
  },
};

export default namespace('presence', messages);
