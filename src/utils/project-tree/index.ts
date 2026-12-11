import { getAncestors, getBaseName, getDirName } from '@/utils/project-path';
import type { ProjectEntries } from '@/types/project';

export interface ProjectTreeNode {
  name: string;
  /** 相對於專案根目錄的完整路徑 */
  path: string;
  kind: 'file' | 'folder';
  children: readonly ProjectTreeNode[];
}

type Kinds = ReadonlyMap<string, ProjectTreeNode['kind']>;

function compareNodes(a: ProjectTreeNode, b: ProjectTreeNode) {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;

  return a.name.localeCompare(b.name, 'en');
}

function buildLevel(kinds: Kinds, parent: string): ProjectTreeNode[] {
  return [...kinds]
    .filter(([path]) => getDirName(path) === parent)
    .map(([path, kind]) => ({
      name: getBaseName(path),
      path,
      kind,
      children: kind === 'folder' ? buildLevel(kinds, path) : [],
    }))
    .toSorted(compareNodes);
}

/** 由扁平的檔案路徑（與空資料夾）推導出檔案樹；同一層內資料夾在前，其餘依名稱排序 */
export function buildProjectTree({ files, folders }: ProjectEntries): ProjectTreeNode[] {
  const folderPaths = [...files.map(file => file.path), ...folders].flatMap(getAncestors);
  const kinds: Kinds = new Map([
    ...[...folderPaths, ...folders].map(path => [path, 'folder'] as const),
    ...files.map(file => [file.path, 'file'] as const),
  ]);

  return buildLevel(kinds, '');
}
