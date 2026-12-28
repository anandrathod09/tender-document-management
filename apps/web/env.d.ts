/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Product name shown in the app until the real name is decided. */
  readonly VITE_PRODUCT_NAME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** The app version from the root package.json, e.g. "1.0.0" (set in vite.config.ts). */
declare const __APP_VERSION__: string
/** Short commit id of the build, or "" when it was not built from git. */
declare const __APP_COMMIT__: string
/** When the build was made (ISO time). */
declare const __APP_BUILT_AT__: string
