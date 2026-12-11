import type { ProjectEntryError } from '@/types/project';

export const ENTRY_ERROR_MESSAGES: Record<ProjectEntryError, string> = {
  'invalid-path': 'This name is not valid.',
  'already-exists': 'A file or folder with this name already exists.',
  'not-found': 'This item no longer exists.',
  'parent-is-file': 'A file cannot contain other items.',
  'into-itself': 'A folder cannot be moved into itself.',
};

/** 把輸入的名稱接到所在資料夾之後；名稱本身可以帶 `/` 一次建立多層 */
export function joinEntryPath(parent: string, name: string) {
  return parent ? `${parent}/${name}` : name;
}
