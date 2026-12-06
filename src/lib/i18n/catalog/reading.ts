// pt-BR source catalog: assisted reading (lib/reading, docs/SPEC-LEITURA.md).
import { namespace } from '../core.svelte.ts';

export const messages = {
  mode: 'leitura',
  pacerLabel: 'Ritmo de leitura',
  region: 'Leitura com ritmo',
  pause: 'Pausar',
  resume: 'Retomar',
  exit: 'Sair da leitura',
  paused: 'pausado',
  running: 'lendo',
  done: 'fim da nota',
  progress: '{pct}%',
  left: 'faltam ~{t}',
  wpm: '{n} ppm',
  time: {
    seconds: '{n} s',
    minutes: '{m} min',
    minutesSeconds: '{m} min {s} s',
  },
  continue: 'Continuar de onde parou ({ago})',
  continueKeys: 'Enter continua · Esc começa do início',
  legend: {
    space: 'espaço',
    pause: 'pausa',
    sentence: 'frase',
    wpm: 'ppm',
    voice: 'voz',
    exit: 'sair',
  },
  toast: {
    noText: 'Esta nota não tem texto corrido.',
    empty: 'Nada para ler nesta nota.',
    needsReader: 'Abra a nota na leitura para ler com foco.',
    pacedOnly: 'Este modo chega em breve. Por enquanto: Ritmo.',
    voiceSoon: 'A voz chega em breve.',
    bionicSoon: 'A ênfase biônica chega em breve.',
    aiOff: 'IA não configurada · :settings ia',
    rampOn: 'Rampa de velocidade ligada.',
    rampOff: 'Rampa de velocidade desligada.',
    noLink: 'Sem link neste trecho.',
    wpm: '{n} palavras por minuto',
  },
};

export default namespace('reading', messages);
