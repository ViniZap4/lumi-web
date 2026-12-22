// pt-BR source catalog: a lumi with a fixed server (LUMI-365).
import { namespace } from '../core.svelte.ts';

export const messages = {
  otherServer: 'Este lumi funciona só com o servidor dele. O link aponta para outro servidor.',
  unreachable: 'O servidor não respondeu.',
  retry: 'Tentar de novo',
  held: {
    one: '{n} conta de outro servidor está guardada neste aparelho. Este lumi não a usa; as cópias offline e as edições não enviadas dela continuam aqui.',
    other: '{n} contas de outros servidores estão guardadas neste aparelho. Este lumi não as usa; as cópias offline e as edições não enviadas delas continuam aqui.',
  },
};

export default namespace('fixedServer', messages);
