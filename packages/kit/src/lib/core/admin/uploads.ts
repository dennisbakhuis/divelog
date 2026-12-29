import type { Attachment } from '../dive/types.js';

/**
 * What a photo field offers. HEIC is left out on purpose: an iPhone then hands over a JPEG, which
 * the server reads with far less memory.
 */
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp';

/**
 * Whether an upload of this kind starts out public. Only photos lose their metadata on the
 * server; any other file may still say where it was made and who was there, so it starts private.
 */
export function startsPublic(kind: Attachment['kind']): boolean {
  return kind === 'photo';
}

/**
 * The form fields of an upload. A photo left public sends no choice: the server then shows it
 * when it really is a photo, and keeps any other file private.
 */
export function uploadFields(kind: Attachment['kind'], isPublic: boolean): Record<string, string> {
  if (kind === 'photo' && isPublic) return { kind };
  return { kind, public: String(kind !== 'scan' && isPublic) };
}
