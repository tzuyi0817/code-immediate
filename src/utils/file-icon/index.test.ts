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
  ])('picks an icon for %s by its extension', (path, icon) => {
    expect(getFileIcon(path).icon).toBe(icon);
  });

  it('gives package.json its own icon regardless of folder', () => {
    expect(getFileIcon('package.json').icon).toBe('fa-brands fa-npm');
    expect(getFileIcon('packages/ui/package.json').icon).toBe('fa-brands fa-npm');
  });

  it('falls back to a generic file icon', () => {
    expect(getFileIcon('LICENSE').icon).toBe('fa-regular fa-file');
    expect(getFileIcon('.gitignore').icon).toBe('fa-regular fa-file');
    expect(getFileIcon('data.bin').icon).toBe('fa-regular fa-file');
  });
});
