// DrivaBot - drivabot.com
// Replaced by esbuild's `define` in a release build (scripts/build-release.mjs); `tsc` dev builds keep 'dev'.
declare const __DRIVABOT_VERSION__: string | undefined;

export const VERSION = typeof __DRIVABOT_VERSION__ === 'string' ? __DRIVABOT_VERSION__ : 'dev';
