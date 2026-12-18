import { IMPORT_MAP, IMPORT_MAP_BUILD_IN_SOURCES } from '@/constants/import-map';
import { VERSION } from '@/constants/template';

const localLibraries = Object.keys(import.meta.glob('/public/lib/**/*.{js,mjs}'));

describe('IMPORT_MAP', () => {
  it('為以 automatic jsx runtime 建置的套件解析 react/jsx-runtime', () => {
    expect(IMPORT_MAP.React.imports['react/jsx-runtime']).toBe(`./lib/react@${VERSION.REACT}/jsx-runtime.mjs`);
    expect(IMPORT_MAP_BUILD_IN_SOURCES.has('react/jsx-runtime')).toBe(true);
  });

  it('import map 參照的每個本地函式庫檔案都有附上', () => {
    const localSources = Object.values(IMPORT_MAP)
      .flatMap(template => Object.values(template?.imports ?? {}))
      .filter(source => source.startsWith('./lib/'));

    expect(localSources.length).toBeGreaterThan(0);

    for (const source of localSources) {
      expect(localLibraries).toContain(source.replace('./', '/public/'));
    }
  });
});
