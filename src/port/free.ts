import { createServer } from "node:net";
import { MAX_PORT, MIN_PORT } from "./parser";

const LOCAL_HOSTS = ["127.0.0.1", "0.0.0.0", "::1", "::"];

async function canListen(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();

    server.once("error", (error: NodeJS.ErrnoException) => {
      resolve(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT");
    });

    server.once("listening", () => {
      server.close(() => {
        resolve(true);
      });
    });

    server.listen({ port, host, ipv6Only: host.includes(":") });
  });
}

export async function isPortAvailable(port: number): Promise<boolean> {
  for (const host of LOCAL_HOSTS) {
    if (!(await canListen(port, host))) return false;
  }
  return true;
}

export async function findFreePort(startPort = 3000): Promise<number> {
  const normalizedStart = Math.max(MIN_PORT, startPort);
  for (let candidate = normalizedStart; candidate <= MAX_PORT; candidate++) {
    const available = await isPortAvailable(candidate);
    if (available) {
      return candidate;
    }
  }
  throw new Error("no available port found");
}
