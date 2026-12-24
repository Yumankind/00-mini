/** Types for `check-site-images.mjs`, so the vitest suite can import it from TypeScript. */
export declare const REPO_ROOT: string;
export declare const DEFAULT_SITE: string;
export declare const SOURCE_PUBLIC: string;
export declare const PRODUCT_ORIGINS: string[];
export declare const IMAGE_EXT: RegExp;
export declare function referencedImagePaths(text: string): string[];
export declare function filesUnder(dir: string): string[];
export declare function problemsIn(siteDir: string, sourcePublic?: string): string[];
