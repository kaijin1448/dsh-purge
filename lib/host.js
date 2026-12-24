import { adapterFor, detectSurface } from "./surface.js";
import * as desktop from "./desktop.js";
import * as web from "./web.js";

const ADAPTERS = {
  web,
  desktop,
};

export function currentSurface(input) {
  return detectSurface(input);
}

export function hostAdapter(kind = detectSurface()) {
  return ADAPTERS[adapterFor(kind)] || web;
}

export function scheduleRestart(request, ctx, options = {}) {
  return hostAdapter().scheduleRestart(request, ctx, options);
}

export function scheduleCleanupRestart(opts) {
  return hostAdapter().scheduleCleanupRestart(opts);
}

/** 真正换回官方 asar 后的重启只适用于桌面面；转发到 desktop.js。 */
export function scheduleRestoredOfficialRestart(opts) {
  return desktop.scheduleRestoredOfficialRestart(opts);
}

export function findDesktopAppExecutable(input) {
  return desktop.findDesktopAppExecutable(input);
}

export function appDirForExecutable(exe) {
  return desktop.appDirForExecutable(exe);
}

export function restartNote() {
  return hostAdapter().restartNote();
}
