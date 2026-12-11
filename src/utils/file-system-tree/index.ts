import type { ProjectFile } from '@/types/project';
import type { FileSystemTree } from '@webcontainer/api';

interface Entry {
  /** 相對於目前這一層的剩餘路徑片段 */
  segments: readonly string[];
  /** 檔案內容；空資料夾沒有內容 */
  content?: string;
}

function buildTree(entries: readonly Entry[]): FileSystemTree {
  const groups = Map.groupBy(
    entries.filter(entry => entry.segments.length > 0),
    entry => entry.segments[0] ?? '',
  );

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
