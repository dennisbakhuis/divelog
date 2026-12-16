/** The word a dive tag goes by on screen; the stored tag `dpv` reads as "scooter". */
export function tagLabel(tag: string): string {
  return tag === 'dpv' ? 'scooter' : tag;
}
