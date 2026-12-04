// pt-BR source catalog: the shared-book AI banner (lib/ai-shell, in the
// shell chunk; the rest of the AI copy lives in `ai`, loaded lazily).
import { namespace } from '../core.svelte.ts';

export const messages = {
  banner: 'A IA está ativada neste livro por {who} ({mode}).',
  someAdmin: 'um administrador',
  read: 'leitura',
  readWrite: 'leitura e escrita',
};

export default namespace('aiShell', messages);
