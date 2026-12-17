// Minimal declarations for the Node.js APIs used by src/, bin/ and scripts/.
// The project's only dev dependency is `typescript`, so @types/node is intentionally not installed;
// extend this file when new Node APIs are used.

declare module 'node:fs' {
  interface Dirent {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
  }
  interface Stats {
    size: number;
    isFile(): boolean;
    isDirectory(): boolean;
  }
  interface FileBuffer extends Uint8Array {
    toString(encoding?: 'utf8'): string;
  }
  export function readFileSync(path: string): FileBuffer;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[];
  export function statSync(path: string): Stats;
  export function existsSync(path: string): boolean;
  export function writeFileSync(path: string, data: string): void;
  export function appendFileSync(path: string, data: string): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function relative(from: string, to: string): string;
  export function dirname(path: string): string;
  export function isAbsolute(path: string): boolean;
}

declare module 'node:child_process' {
  export function spawnSync(command: string, args: string[], options?: { stdio?: 'inherit' | 'pipe' }): { status: number | null };
}

declare var process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exitCode: number | undefined;
  execPath: string;
  stdout: { write(text: string): boolean };
  stderr: { write(text: string): boolean };
};
