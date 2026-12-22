import { defineConfig } from 'tsup';

const buildId = process.env.SHEET_CAT_BUILD_ID ?? `local.${Date.now()}`;
if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/.test(buildId)) {
  throw new Error('SHEET_CAT_BUILD_ID deve ter segmentos alfanuméricos ou hífens, separados por pontos');
}

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'cli/main': 'src/cli/main.ts',
  },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  removeNodeProtocol: false,
  define: { __SHEET_CAT_BUILD_ID__: JSON.stringify(buildId) },
  dts: { entry: { index: 'src/index.ts' } },
  sourcemap: true,
  clean: true,
  splitting: true,
});
