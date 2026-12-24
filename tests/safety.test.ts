import { createServer } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { isDevProcess, processBelongsToProject } from "../src/commands/dev";
import { detectSpecialSource } from "../src/commands/inspect";
import { runKill } from "../src/commands/kill";
import { toShellCommand } from "../src/commands/run";
import { Printer } from "../src/output";
import type { CommandRunner } from "../src/platform/command";
import { isDockerProcess } from "../src/platform/docker";
import { isPortAvailable } from "../src/port/free";
import {
  getAllProcesses,
  getOwnAncestorPids,
  getProcessAncestry,
  getSupervisorRoot,
  isInteractiveShell,
  type ProcessRawInfo,
} from "../src/process/tree";
import { terminateProcess } from "../src/process/kill";
import { searchProcesses } from "../src/process/search";
import type { PlatformProvider, ProcessInfo } from "../src/types";

const silentRunner: CommandRunner = () => Promise.resolve("");

type Row = [pid: number, ppid: number, name: string, command: string];

function processMap(rows: Row[]): Map<number, ProcessRawInfo> {
  return new Map(
    rows.map(([pid, ppid, name, command]) => [
      pid,
      { pid, ppid, name, command },
    ]),
  );
}

function listener(overrides: Partial<ProcessInfo> = {}): ProcessInfo {
  return {
    pid: 4242,
    port: 3000,
    process: "node",
    user: "",
    command: "node server.js",
    protocol: "tcp",
    state: "listen",
    ...overrides,
  };
}

describe("tree kill never reaches the terminal", () => {
  const server: Row[] = [
    [10, 9, "node", "node server.js"],
    [9, 8, "npm", "npm run dev"],
  ];

  const terminals: [string, Row[]][] = [
    [
      "a macOS login shell",
      [
        [8, 7, "-zsh", "-zsh"],
        [7, 6, "login", "login -fp me"],
        [6, 1, "iTerm2", "/Applications/iTerm.app/Contents/MacOS/iTerm2"],
      ],
    ],
    [
      "Ghostty",
      [
        [8, 7, "zsh", "/bin/zsh"],
        [7, 1, "ghostty", "ghostty"],
      ],
    ],
    [
      "an unknown terminal",
      [
        [8, 7, "bash", "bash --login"],
        [7, 1, "newterm", "newterm"],
      ],
    ],
    [
      "a desktop app that runs tasks",
      [
        [8, 7, "zsh", "/bin/zsh -c npm run dev"],
        [
          7,
          1,
          "Visual",
          "/Applications/Visual Studio Code.app/Contents/MacOS/Electron",
        ],
      ],
    ],
  ];

  for (const [label, rows] of terminals) {
    it(`stops at npm below ${label}`, async () => {
      const ancestry = await getProcessAncestry(
        10,
        silentRunner,
        processMap([...server, ...rows]),
      );
      expect(getSupervisorRoot(ancestry)?.pid).toBe(9);
    });
  }

  it("tells prompts apart from shells that run one command", () => {
    expect(isInteractiveShell("-zsh", "-zsh")).toBe(true);
    expect(isInteractiveShell("zsh", "/bin/zsh -il")).toBe(true);
    expect(isInteractiveShell("bash", "bash --init-file /tmp/init.sh")).toBe(
      true,
    );
    expect(
      isInteractiveShell(
        "bash",
        '"C:\\Program Files\\Git\\bin\\bash.exe" --login -i',
      ),
    ).toBe(true);
    expect(isInteractiveShell("sh", "sh -c next dev")).toBe(false);
    expect(isInteractiveShell("bash", "bash start.sh")).toBe(false);
    expect(isInteractiveShell("cmd", "cmd.exe /d /s /c npm run dev")).toBe(
      false,
    );
    expect(isInteractiveShell("node", "node")).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "reads the full name when ps cuts the path short",
    async () => {
      const processes = await getAllProcesses(() =>
        Promise.resolve(
          "20 1 me /opt/homebrew/bi /opt/homebrew/bin/fish -l\n21 20 me node node server.js",
        ),
      );
      expect(processes.get(20)?.name).toBe("fish");
      expect(processes.get(21)?.name).toBe("node");
    },
  );

  it("stops below an app bundle outside the Applications folder", async () => {
    const ancestry = await getProcessAncestry(
      10,
      silentRunner,
      processMap([
        ...server,
        [
          8,
          1,
          "Application",
          "/Users/me/Library/Application Support/x/tool.app/Contents/MacOS/tool --flag",
        ],
      ]),
    );
    expect(ancestry.map((node) => node.pid)).toEqual([10, 9]);
  });

  it("collects the processes killx itself runs under", () => {
    const pids = getOwnAncestorPids(
      processMap([
        [process.pid, 50, "node", "killx"],
        [50, 40, "zsh", "zsh"],
        [40, 1, "tool", "tool"],
      ]),
    );
    expect([...pids]).toEqual([50, 40]);
  });

  it("does not kill a parent that killx shares with the listener", async () => {
    const ps = [
      `${process.pid} 40 me node killx 3000 --tree`,
      "30 20 me node node server.js",
      "20 40 me npm npm run dev",
      "40 1 me runner runner",
    ].join("\n");
    const signalled: number[] = [];
    const kill = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) {
        throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
      }
      signalled.push(pid);
      return true;
    });
    try {
      await runKill({
        ports: [3000],
        tree: true,
        yes: true,
        provider: {
          list: () => Promise.resolve([]),
          find: () => Promise.resolve([listener({ pid: 30 })]),
        },
        printer: new Printer({ writer: () => {} }),
        runner: (file) => Promise.resolve(file === "ps" ? ps : ""),
      });
    } finally {
      kill.mockRestore();
    }
    expect(signalled).toContain(20);
    expect(signalled).not.toContain(40);
  });
});

describe("dev cleanup only matches dev servers", () => {
  it("ignores apps and databases whose names contain a tool name", () => {
    expect(isDevProcess("mongod", "/opt/homebrew/bin/mongod --config x")).toBe(
      false,
    );
    expect(
      isDevProcess(
        "Google",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ),
    ).toBe(false);
    expect(isDevProcess("redis-server", "redis-server /srv/next")).toBe(false);
  });

  it("still finds versioned, bundled and compiled servers", () => {
    expect(isDevProcess("python3.1", "python3.12 -m http.server")).toBe(true);
    expect(
      isDevProcess("workerd", "/w/app/node_modules/workerd/bin/workerd serve"),
    ).toBe(true);
    expect(isDevProcess("main", "/tmp/go-build123/b001/exe/main")).toBe(true);
  });

  it("leaves other projects alone", async () => {
    const belongs = (command: string, cwd: string) =>
      processBelongsToProject(
        listener({ command }),
        cwd,
        "/w/app",
        silentRunner,
      );
    expect(await belongs("node /w/app-two/s.js", "/w/app-two")).toBe(false);
    expect(await belongs("node /old/app/s.js", "/old/app")).toBe(false);
    expect(await belongs("node /w/app/s.js", "")).toBe(true);
    expect(await belongs("node s.js", "/w/app/api")).toBe(true);
  });
});

describe("Docker ports", () => {
  const docker = (port: number) =>
    listener({
      pid: 900,
      port,
      process: "com.docker.backend",
      command: "com.docker.backend",
    });
  const provider: PlatformProvider = {
    list: () => Promise.resolve([]),
    find: (port) => Promise.resolve([docker(port)]),
  };

  it("stops every container when one Docker process holds the ports", async () => {
    const stopped: string[] = [];
    const runner: CommandRunner = (_file, args) => {
      if (args[0] === "stop") {
        stopped.push(args.at(-1)!);
        return Promise.resolve("");
      }
      return Promise.resolve(
        [
          {
            ID: "a",
            Names: "db",
            Image: "pg",
            Ports: "0.0.0.0:5432->5432/tcp",
          },
          {
            ID: "b",
            Names: "kv",
            Image: "rd",
            Ports: "0.0.0.0:6379->6379/tcp",
          },
        ]
          .map((row) => JSON.stringify(row))
          .join("\n"),
      );
    };
    await runKill({
      ports: [5432, 6379],
      yes: true,
      provider,
      printer: new Printer({ writer: () => {} }),
      runner,
    });
    expect(stopped).toEqual(["db", "kv"]);
  });

  it("refuses to kill Docker when the container is unknown", async () => {
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    try {
      await expect(
        runKill({
          ports: [5432],
          yes: true,
          provider,
          printer: new Printer({ writer: () => {} }),
          runner: silentRunner,
        }),
      ).rejects.toThrow("container could not be found");
      expect(kill).not.toHaveBeenCalled();
    } finally {
      kill.mockRestore();
    }
  });
});

describe("processes that change or belong elsewhere", () => {
  const printer = () =>
    new Printer({ writer: () => {}, errorWriter: () => {} });

  function gone(): never {
    throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
  }

  it("stops a container once when it publishes several ports", async () => {
    let running = true;
    const stops: string[] = [];
    const runner: CommandRunner = (_file, args) => {
      if (args[0] === "stop") {
        stops.push(args.at(-1)!);
        running = false;
        return Promise.resolve("");
      }
      return Promise.resolve(
        running
          ? JSON.stringify({
              ID: "a",
              Names: "web",
              Image: "nginx",
              Ports: "0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp",
            })
          : "",
      );
    };
    await runKill({
      ports: [80, 443],
      yes: true,
      provider: {
        list: () => Promise.resolve([]),
        find: (port) =>
          Promise.resolve([
            listener({ port, process: "OrbStack Helper", command: "OrbStack" }),
          ]),
      },
      printer: printer(),
      runner,
    });
    expect(stops).toEqual(["web"]);
  });

  it("recognizes other container runtimes", () => {
    for (const name of ["OrbStack Helper", "limactl", "gvproxy", "colima"]) {
      expect(isDockerProcess(name)).toBe(true);
    }
    expect(isDockerProcess("ssh", "ssh -L 1:localhost:1 host")).toBe(false);
  });

  it("says so when something starts on the port again", async () => {
    const kill = vi
      .spyOn(process, "kill")
      .mockImplementation((_pid, signal) => (signal === 0 ? gone() : true));
    const attempt = (command: string, tree = false) =>
      runKill({
        ports: [3000],
        yes: true,
        tree,
        provider: {
          list: () => Promise.resolve([listener({ pid: 5000, command })]),
          find: () => Promise.resolve([listener()]),
        },
        printer: printer(),
        runner: silentRunner,
      });
    try {
      await expect(attempt("node server.js")).rejects.toThrow(
        /in use again by node \(PID 5000\)[^]*killx 3000 --tree/,
      );
      await expect(
        attempt("/opt/homebrew/Cellar/node/26.1.0/bin/node server.js"),
      ).rejects.toThrow("killx 3000 --tree");
      await expect(attempt("node server.js", true)).rejects.toThrow(
        "killx trace 3000",
      );
      await expect(
        attempt("/opt/homebrew/opt/postgresql@17/bin/postgres -D x"),
      ).rejects.toThrow("brew services stop postgresql@17");
    } finally {
      kill.mockRestore();
    }
  });

  it.skipIf(process.platform === "win32")(
    "does not force kill a new process that reused the PID",
    async () => {
      const signals: unknown[] = [];
      const kill = vi.spyOn(process, "kill").mockImplementation((_pid, sig) => {
        if (sig !== 0) signals.push(sig);
        return true;
      });
      let calls = 0;
      try {
        await terminateProcess(4242, { timeoutMs: 60 }, () =>
          Promise.resolve(`4242 Thu Dec 24 19:00:0${calls++} 2026`),
        );
      } finally {
        kill.mockRestore();
      }
      expect(signals).toEqual(["SIGTERM"]);
    },
  );

  it.runIf(process.platform === "darwin")(
    "leaves macOS services alone unless forced",
    async () => {
      const kill = vi.spyOn(process, "kill").mockReturnValue(true);
      const airplay = listener({
        port: 5000,
        process: "AirPlay Receiver",
        command:
          "/System/Library/CoreServices/AirPlay Receiver.app/Contents/MacOS/AirPlay Receiver",
      });
      try {
        await expect(
          runKill({
            ports: [5000],
            yes: true,
            provider: {
              list: () => Promise.resolve([]),
              find: () => Promise.resolve([airplay]),
            },
            printer: printer(),
            runner: silentRunner,
          }),
        ).rejects.toThrow(/belongs to macOS[^]*AirPlay Receiver in System/);
        expect(kill).not.toHaveBeenCalled();
      } finally {
        kill.mockRestore();
      }
    },
  );

  it("does not treat editor helpers as dev servers", () => {
    expect(
      isDevProcess(
        "node",
        "/Applications/Cursor.app/Contents/Resources/helpers/node server.js",
      ),
    ).toBe(false);
    expect(
      isDevProcess("node", "node /home/me/.vscode/extensions/x/server.js"),
    ).toBe(false);
    expect(isDevProcess("tsx", "tsx watch src/index.ts")).toBe(true);
  });

  it.skipIf(process.platform === "win32")(
    "reads usage printed with a decimal comma",
    async () => {
      const [match] = await searchProcesses("node", () =>
        Promise.resolve("10 me 12,5 0,3 node server.js"),
      );
      expect(match).toMatchObject({ cpu: 12.5, memory: 0.3 });
    },
  );
});

describe("ports and commands", () => {
  for (const host of ["127.0.0.1", "0.0.0.0", "::1", "::"]) {
    it(`does not call a port free while ${host} holds it`, async (context) => {
      const server = createServer();
      const port = await new Promise<number>((resolve) => {
        server.once("error", () => resolve(0));
        server.listen(0, host, () => {
          const address = server.address();
          resolve(typeof address === "object" && address ? address.port : 0);
        });
      });
      if (!port) return context.skip();
      try {
        expect(await isPortAvailable(port)).toBe(false);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  }

  it("does not label ordinary commands as SSH tunnels", () => {
    const source = (process: string, command: string) =>
      detectSpecialSource(listener({ process, command })).source;
    expect(source("node", "node server.js --log-level info")).toBe("Native");
    expect(source("ssh", "ssh -NL 3306:localhost:3306 host")).toBe("ssh -L");
  });

  it.skipIf(process.platform === "win32")(
    "keeps spaces and symbols in run arguments",
    () => {
      expect(toShellCommand(["npm", "run", "dev"])).toBe("npm run dev");
      expect(toShellCommand(["node", "-e", "log('a  b')"])).toBe(
        `node -e 'log('\\''a  b'\\'')'`,
      );
      expect(toShellCommand(["npm run a && npm run b"])).toBe(
        "npm run a && npm run b",
      );
    },
  );
});
