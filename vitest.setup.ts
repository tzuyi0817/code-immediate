import { cleanup } from '@testing-library/vue';
import ResizeObserver from 'resize-observer-polyfill';
import { mswServer } from '@/mocks/server';
import { mockAnimation } from '@/test-utils/mocks/animation';
import '@testing-library/jest-dom/vitest';
import 'vitest-canvas-mock';

beforeAll(() => mswServer.listen());

afterEach(() => {
  cleanup();
  mswServer.resetHandlers();
});

afterAll(() => mswServer.close());

vi.stubGlobal('localStorage', jsdom.window.localStorage);
vi.stubGlobal('ResizeObserver', ResizeObserver);
vi.stubGlobal(
  'matchMedia',
  vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
);

Element.prototype.animate = vi.fn().mockImplementation(() => mockAnimation);
// jsdom 沒有版面，也就沒有 scrollIntoView
Element.prototype.scrollIntoView = vi.fn();
