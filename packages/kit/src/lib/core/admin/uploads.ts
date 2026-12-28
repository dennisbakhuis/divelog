import type { Attachment } from '../dive/types.js';

/**
 * Whether an upload of this kind starts out public. A scan holds private notes, and a map is
 * often someone else's work, uploaded only to trace over.
 */
export function startsPublic(kind: Attachment['kind']): boolean {
  return kind !== 'scan' && kind !== 'map';
}
