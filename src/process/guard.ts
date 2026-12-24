import type { ProcessInfo } from "../types";

const MACOS_SYSTEM_PATHS =
  /^\/(System\/Library\/(CoreServices|PrivateFrameworks)|usr\/libexec)\//;

const HOMEBREW_SERVICE =
  /^(?:\/opt\/homebrew|\/usr\/local|\/home\/linuxbrew\/\.linuxbrew)\/(?:opt|Cellar)\/([^/\s]+)\/\S*\/(?:mongod|postgres|redis-server|mysqld|mariadbd|nginx|caddy|httpd|memcached|rabbitmq-server)(?:\s|$)/;

export function isSystemProcess(command: string): boolean {
  return process.platform === "darwin" && MACOS_SYSTEM_PATHS.test(command);
}

export function describeSystemProcess(target: ProcessInfo): string {
  const isAirPlay = /airplay|controlce/i.test(target.process);
  const advice = isAirPlay
    ? "Turn off AirPlay Receiver in System Settings, under General > AirDrop & Handoff"
    : `killx ${target.port} --force`;
  return `✗ Port ${target.port} belongs to macOS (${target.process})\n\nTry:\n  ${advice}`;
}

export function getHomebrewService(command: string): string | undefined {
  return HOMEBREW_SERVICE.exec(command)?.[1];
}
