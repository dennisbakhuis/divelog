/**
 * A field for a number that is finished with a key: on an iPhone only a number field has digits
 * and a Return key. It may refuse a comma, by the language of the phone; a point it always takes.
 */
export function digitsWithReturn(coarse: boolean) {
  if (!coarse) return { type: 'text', inputmode: 'decimal' } as const;
  return {
    type: 'number',
    step: 'any',
    // Not beforeinput: Safari drops the comma before that comes.
    onkeydowncapture(e: KeyboardEvent) {
      if (e.key !== ',') return;
      e.preventDefault();
      document.execCommand('insertText', false, '.');
    },
  } as const;
}
