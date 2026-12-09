import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error rollup-plugin-toml does not ship TypeScript declarations
import tomlPlugin from 'rollup-plugin-toml';
import { requireGoogleClientIdPlugin } from './src/utils/viteEnv';

export default defineConfig({
  base: './',
  preview: {
    port: 5173,
  },
  plugins: [react(), tomlPlugin as PluginOption, requireGoogleClientIdPlugin()],
});
