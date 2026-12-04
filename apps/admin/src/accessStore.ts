// Holds freshly issued credentials in memory only (never in the URL, storage or logs)
// between the employee form and the access delivery page.
import type { AccessInfo } from '@statewide/shared';

let current: AccessInfo | null = null;
export const setAccess = (a: AccessInfo | null) => { current = a; };
export const takeAccess = () => current;
