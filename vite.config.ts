import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const defaultGlbCandidates: { file: string; url: string }[] = [
    {
      file: path.resolve(__dirname, 'grand_piano.glb'),
      url: '/grand_piano.glb',
    },
    {
      file: path.resolve(__dirname, 'public/grand_piano.glb'),
      url: '/grand_piano.glb',
    },
    {
      file: path.resolve(__dirname, 'src/assets/grand_piano.glb'),
      url: '/src/assets/grand_piano.glb',
    },
  ];
  const matchedGlb = defaultGlbCandidates.find((c) => fs.existsSync(c.file));
  const defaultGlbUrl = matchedGlb ? matchedGlb.url : '';

  const defaultTvGlbCandidates: { file: string; url: string }[] = [
    {
      file: path.resolve(__dirname, 'Old_TV_fJOAh4.glb'),
      url: '/Old_TV_fJOAh4.glb',
    },
    {
      file: path.resolve(__dirname, 'public/Old_TV_fJOAh4.glb'),
      url: '/Old_TV_fJOAh4.glb',
    },
    {
      file: path.resolve(__dirname, 'src/assets/Old_TV_fJOAh4.glb'),
      url: '/src/assets/Old_TV_fJOAh4.glb',
    },
  ];
  const matchedTvGlb = defaultTvGlbCandidates.find((c) => fs.existsSync(c.file));
  const defaultTvGlbUrl = matchedTvGlb ? matchedTvGlb.url : '';

  return {
    define: {
      'import.meta.env.VITE_DEFAULT_GLB_URL': JSON.stringify(defaultGlbUrl),
      'import.meta.env.VITE_DEFAULT_TV_GLB_URL': JSON.stringify(defaultTvGlbUrl),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const rootGlb = path.resolve(__dirname, 'grand_piano.glb');
          if (fs.existsSync(distDir) && fs.existsSync(rootGlb)) {
            fs.copyFileSync(rootGlb, path.resolve(distDir, 'grand_piano.glb'));
          }
          const rootTvGlb = path.resolve(__dirname, 'Old_TV_fJOAh4.glb');
          if (fs.existsSync(distDir) && fs.existsSync(rootTvGlb)) {
            fs.copyFileSync(rootTvGlb, path.resolve(distDir, 'Old_TV_fJOAh4.glb'));
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
