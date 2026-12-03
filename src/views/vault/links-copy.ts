// pt-BR copy shared by the links dialog and the converter (tiny, eager-safe).

export const SKIP_REASON: Record<'missing' | 'ambiguous' | 'unsupported', string> = {
  missing: 'nota não encontrada',
  ambiguous: 'ambíguo (várias notas com este nome)',
  unsupported: 'não dá para escrever como link',
};
