// EP-autopilot-S01: the three-part lock on the hidden Autopilot track (contract: API, "The lock").
// Every `yad auto` command but `stop` needs all three parts on:
//   flag  — `"autopilot": true` in the Product settings (.sdlc/product.json, or hub.json where only that exists);
//   env   — `YAD_AUTOPILOT=1` in the person's shell;
//   token — the file ~/.config/yadflow/autopilot-owner, which only the person makes.
// The token's place has NO override (architecture D9): no variable, flag or setting can point the check at a
// folder an agent controls. `home` is a parameter for tests only; the CLI passes os.homedir().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { productConfigPath } from '../manifest.mjs';
import { readJSON } from '../lib.mjs';

// The token's path under a home folder, as the contract names it.
export const TOKEN_PARTS = Object.freeze(['.config', 'yadflow', 'autopilot-owner']);
export const tokenPath = (home = os.homedir()) => path.join(home, ...TOKEN_PARTS);

// The lock parts in the order every message names them.
export const LOCK_PARTS = Object.freeze(['flag', 'env', 'token']);

// True only for a plain file: a folder, a link (it could point anywhere) or nothing reads as off.
function plainFile(p) {
  try { return fs.lstatSync(p).isFile(); } catch { return false; }
}

// Each part of the lock, and whether all three are on. A settings file that is missing, does not parse or is
// not an object reads as flag off; only the literal `true` turns it on.
export function lockState(root, env = process.env, home = os.homedir()) {
  const settings = root ? readJSON(productConfigPath(root), null) : null;
  const flag = !!settings && typeof settings === 'object' && !Array.isArray(settings) && settings.autopilot === true;
  const envOn = env?.YAD_AUTOPILOT === '1';
  const token = plainFile(tokenPath(home));
  return { flag, env: envOn, token, on: flag && envOn && token };
}

// The parts that are off, in LOCK_PARTS order.
export const partsOff = (state) => LOCK_PARTS.filter((p) => !state[p]);
