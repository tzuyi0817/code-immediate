import { getLanguageFromPath } from '.';

describe('getLanguageFromPath', () => {
  it.each([
    ['index.html', 'html'],
    ['src/style.css', 'css'],
    ['src/style.scss', 'scss'],
    ['src/style.less', 'less'],
    ['src/style.sass', 'sass'],
    ['src/style.styl', 'stylus'],
    ['src/main.js', 'javascript'],
    ['src/main.mjs', 'javascript'],
    ['vite.config.cjs', 'javascript'],
    ['src/main.ts', 'typescript'],
    ['src/types.d.ts', 'typescript'],
    ['vite.config.mts', 'typescript'],
    ['src/App.jsx', 'jsx'],
    ['src/App.tsx', 'tsx'],
    ['src/App.vue', 'vue'],
    ['package.json', 'json'],
    ['README.md', 'markdown'],
    ['pnpm-lock.yaml', 'yaml'],
    ['config.yml', 'yaml'],
  ])('maps %s to %s', (path, language) => {
    expect(getLanguageFromPath(path)).toBe(language);
  });

  it('ignores the case of the extension', () => {
    expect(getLanguageFromPath('src/App.VUE')).toBe('vue');
  });

  it('falls back to plain text for unknown or missing extensions', () => {
    expect(getLanguageFromPath('LICENSE')).toBe('plaintext');
    expect(getLanguageFromPath('.gitignore')).toBe('plaintext');
    expect(getLanguageFromPath('data.bin')).toBe('plaintext');
  });
});
