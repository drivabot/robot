// DrivaBot - drivabot.com
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  clean: true,
  loader: { '.yml': 'text' },
});
