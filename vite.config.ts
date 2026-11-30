import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';

interface LocalFirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

function readOptionalLocalFirebaseConfig(): LocalFirebaseAppletConfig {
  const cfgPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as LocalFirebaseAppletConfig;
  } catch {
    return {};
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const localFb = readOptionalLocalFirebaseConfig();

  const resolvedFirebase = {
    VITE_FIREBASE_API_KEY: env.VITE_FIREBASE_API_KEY || localFb.apiKey || '',
    VITE_FIREBASE_AUTH_DOMAIN: env.VITE_FIREBASE_AUTH_DOMAIN || localFb.authDomain || '',
    VITE_FIREBASE_PROJECT_ID: env.VITE_FIREBASE_PROJECT_ID || localFb.projectId || '',
    VITE_FIREBASE_STORAGE_BUCKET: env.VITE_FIREBASE_STORAGE_BUCKET || localFb.storageBucket || '',
    VITE_FIREBASE_MESSAGING_SENDER_ID:
      env.VITE_FIREBASE_MESSAGING_SENDER_ID || localFb.messagingSenderId || '',
    VITE_FIREBASE_APP_ID: env.VITE_FIREBASE_APP_ID || localFb.appId || '',
    VITE_FIREBASE_DATABASE_ID:
      env.VITE_FIREBASE_DATABASE_ID || localFb.firestoreDatabaseId || '(default)',
  };

  // Forward runtime vars into local Miniflare workerd ONLY during `vite dev` (never baked into production dist)
  const devWorkerVars: Record<string, string> = {};
  if (command === 'serve') {
    const devVarKeys = [
      'GROQ_API_KEY',
      'GROQ_MODEL',
      'GEMINI_API_KEY',
      'POLLINATIONS_API_KEY',
      'SPEC_SIGNING_SECRET',
      'SIGNED_URL_TTL_SEC',
      'FIREBASE_PROJECT_ID',
    ] as const;
    for (const key of devVarKeys) {
      const value = env[key] || process.env[key];
      if (value && value.trim()) {
        devWorkerVars[key] = value.trim();
      }
    }
    if (!devWorkerVars.FIREBASE_PROJECT_ID && resolvedFirebase.VITE_FIREBASE_PROJECT_ID) {
      devWorkerVars.FIREBASE_PROJECT_ID = resolvedFirebase.VITE_FIREBASE_PROJECT_ID;
    }
  }

  return {
    define: {
      'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_API_KEY,
      ),
      'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_AUTH_DOMAIN,
      ),
      'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_PROJECT_ID,
      ),
      'import.meta.env.VITE_FIREBASE_STORAGE_BUCKET': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_STORAGE_BUCKET,
      ),
      'import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_MESSAGING_SENDER_ID,
      ),
      'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify(resolvedFirebase.VITE_FIREBASE_APP_ID),
      'import.meta.env.VITE_FIREBASE_DATABASE_ID': JSON.stringify(
        resolvedFirebase.VITE_FIREBASE_DATABASE_ID,
      ),
    },
    plugins: [
      react(),
      tailwindcss(),
      cloudflare(
        command === 'serve'
          ? {
              config: (workerConfig) => ({
                vars: {
                  ...(workerConfig.vars ?? {}),
                  ...devWorkerVars,
                },
              }),
            }
          : undefined,
      ),
      // Copies src/assets into dist/client when static assets exist
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const clientDistDir = path.resolve(import.meta.dirname, 'dist/client');
          const fallbackDistDir = path.resolve(import.meta.dirname, 'dist');
          const targetBase = fs.existsSync(clientDistDir) ? clientDistDir : fallbackDistDir;
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(targetBase, 'src/assets');
          if (fs.existsSync(targetBase) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
