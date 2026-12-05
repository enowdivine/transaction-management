/// <reference types="vite/client" />

/**
 * Vite types `import.meta.env` with an `any` index signature, which would make
 * every env read untyped. Declaring the variables this app actually uses turns
 * them back into `string | undefined` and keeps the no-unsafe-assignment lint
 * rule meaningful.
 */
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
