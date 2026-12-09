// tmux propio (socket "orquesta"), separado del de Remote Control.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const TMUX_ARGS = ['-L', 'orquesta'];
export const tmux = (...args: string[]) => run('tmux', [...TMUX_ARGS, ...args], { maxBuffer: 8e6 });
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function capture(name: string) {
  return (await tmux('capture-pane', '-p', '-t', name)).stdout;
}
export async function liveSessions(): Promise<Set<string>> {
  try { return new Set((await tmux('list-sessions', '-F', '#{session_name}')).stdout.split('\n').filter(Boolean)); }
  catch { return new Set(); }
}
/** Pega texto como un bloque (paste-buffer -p = bracketed paste) y pulsa Enter. */
export async function paste(name: string, text: string) {
  const buf = `orqbuf-${name}`;
  await new Promise<void>((ok, ko) => {
    const p = execFile('tmux', [...TMUX_ARGS, 'load-buffer', '-b', buf, '-'], (e) => (e ? ko(e) : ok()));
    p.stdin!.end(text);
  });
  await tmux('paste-buffer', '-p', '-d', '-b', buf, '-t', name);
  await sleep(250);
  await tmux('send-keys', '-t', name, 'Enter');
}
export const keys = (name: string, ...k: string[]) => tmux('send-keys', '-t', name, ...k);

// Pie de la TUI: "⏸ manual mode on", "⏵⏵ accept edits on", "⏸ plan mode on", "⏵⏵ auto mode on"…
export function modeFromScreen(screen: string): string | null {
  const tail = screen.split('\n').slice(-4).join('\n');
  if (/accept edits on/i.test(tail)) return 'acceptEdits';
  if (/plan mode on/i.test(tail)) return 'plan';
  if (/auto mode on/i.test(tail)) return 'auto';
  if (/bypass permissions on/i.test(tail)) return 'bypassPermissions';
  if (/don.t ask mode on/i.test(tail)) return 'dontAsk';
  if (/manual mode on/i.test(tail)) return 'manual';
  return null;
}
export const isBusy = (screen: string) => /esc to interrupt/i.test(screen);
