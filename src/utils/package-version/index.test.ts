import { http, HttpResponse } from 'msw';
import { mswServer } from '@/mocks/server';
import { pinDependencyVersions } from '.';

const RESOLVE_URL = 'https://data.jsdelivr.com/v1/package/resolve/npm/:spec*';

/** 以假的 jsDelivr 回應取代版本解析，並記下實際查詢了哪些套件 */
function mockResolve(resolved: Record<string, string | null>) {
  const requested: string[] = [];

  mswServer.use(
    http.get(RESOLVE_URL, ({ request }) => {
      const spec = decodeURIComponent(new URL(request.url).pathname.split('/resolve/npm/', 2)[1] ?? '');

      requested.push(spec);

      if (!(spec in resolved)) return new HttpResponse(null, { status: 404 });

      return HttpResponse.json({ version: resolved[spec] });
    }),
  );

  return requested;
}

describe('pinDependencyVersions', () => {
  it('resolves a semver range to the exact version it currently points at', async () => {
    mockResolve({ 'solid-js@^1': '1.9.9', '@types/react@^19.2.0': '19.2.7' });

    expect(await pinDependencyVersions({ 'solid-js': '^1', '@types/react': '^19.2.0' })).toEqual({
      'solid-js': '1.9.9',
      '@types/react': '19.2.7',
    });
  });

  it('keeps exact versions as they are without asking the CDN', async () => {
    const requested = mockResolve({});

    expect(await pinDependencyVersions({ rxjs: '7.8.1', vue: '3.6.0-beta.2' })).toEqual({
      rxjs: '7.8.1',
      vue: '3.6.0-beta.2',
    });
    expect(requested).toEqual([]);
  });

  it('leaves out packages that cannot be resolved, so they fall back to the latest version', async () => {
    mockResolve({ 'vue@latest': '3.5.30', 'nothing@^1': null });

    expect(
      await pinDependencyVersions({
        vue: 'latest',
        nothing: '^1',
        missing: '^2',
        local: 'workspace:*',
      }),
    ).toEqual({ vue: '3.5.30' });
  });

  it('leaves out a package when the request itself fails', async () => {
    mswServer.use(http.get(RESOLVE_URL, () => HttpResponse.error()));

    expect(await pinDependencyVersions({ vue: '^3', rxjs: '7.8.1' })).toEqual({ rxjs: '7.8.1' });
  });
});
