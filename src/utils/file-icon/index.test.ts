import { getFileIcon } from '.';

describe('getFileIcon', () => {
  it.each([
    ['src/App.vue', 'fa-brands fa-vuejs'],
    ['src/App.tsx', 'fa-brands fa-react'],
    ['src/App.jsx', 'fa-brands fa-react'],
    ['src/main.js', 'fa-brands fa-js'],
    ['src/main.ts', 'fa-solid fa-code'],
    ['index.html', 'fa-brands fa-html5'],
    ['src/style.css', 'fa-brands fa-css3-alt'],
    ['src/style.SCSS', 'fa-brands fa-css3-alt'],
    ['README.md', 'fa-brands fa-markdown'],
    ['tsconfig.json', 'fa-solid fa-gear'],
    ['pnpm-lock.yaml', 'fa-solid fa-gear'],
  ])('依副檔名為 %s 選擇圖示', (path, icon) => {
    expect(getFileIcon(path).icon).toBe(icon);
  });

  it('package.json 不論在哪個資料夾都有專屬圖示', () => {
    expect(getFileIcon('package.json').icon).toBe('fa-brands fa-npm');
    expect(getFileIcon('packages/ui/package.json').icon).toBe('fa-brands fa-npm');
  });

  it('退回通用的檔案圖示', () => {
    expect(getFileIcon('LICENSE').icon).toBe('fa-regular fa-file');
    expect(getFileIcon('.gitignore').icon).toBe('fa-regular fa-file');
    expect(getFileIcon('data.bin').icon).toBe('fa-regular fa-file');
  });
});
