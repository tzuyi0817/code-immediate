import type { ProjectFile } from '@/types/project';
import type { FileSystemTree } from '@webcontainer/api';

interface Entry {
  /** 相對於目前這一層的剩餘路徑片段 */
  segments: readonly string[];
  /** 檔案內容；空資料夾沒有內容 */
  content?: string;
}

/** 依第一層名稱分組，保留出現順序 */
function groupByFirstSegment(entries: readonly Entry[]) {
  const groups = new Map<string, Entry[]>();

  for (const entry of entries) {
    const [name] = entry.segments;

    if (name === undefined) continue;

    groups.set(name, [...(groups.get(name) ?? []), entry]);
  }

  return groups;
}

function buildTree(entries: readonly Entry[]): FileSystemTree {
  const groups = groupByFirstSegment(entries);

  return Object.fromEntries(
    [...groups].map(([name, group]) => {
      const file = group.find(entry => entry.segments.length === 1 && entry.content !== undefined);

      if (file) return [name, { file: { contents: file.content ?? '' } }];

      const children = group.map(entry => ({ ...entry, segments: entry.segments.slice(1) }));

      return [name, { directory: buildTree(children) }];
    }),
  );
}

/** 把扁平的專案檔案（與空資料夾）轉成 WebContainer `mount` 需要的巢狀結構 */
export function toFileSystemTree(files: readonly ProjectFile[], folders: readonly string[] = []): FileSystemTree {
  return buildTree([
    ...files.map(({ path, content }) => ({ segments: path.split('/'), content })),
    ...folders.map(path => ({ segments: path.split('/') })),
  ]);
}
