<div align="center">

<img src="https://raw.githubusercontent.com/kiron0/killx/main/images/icon.png" alt="" width="96" height="96">

# killx

Free a busy port with one command.<br>
See what is using it, stop it properly, and keep it from coming back. For macOS, Linux and Windows.

[Website](https://killx.js.org) · [npm](https://www.npmjs.com/package/killx) · [Changelog](https://github.com/kiron0/killx/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/kiron0/killx/issues)

[![npm version](https://img.shields.io/npm/v/killx.svg)](https://www.npmjs.com/package/killx)
[![MIT license](https://img.shields.io/npm/l/killx.svg)](https://github.com/kiron0/killx/blob/main/LICENSE)

</div>

## Quick start

You need Node.js 20 or newer. There is nothing to install:

```bash
npx killx 3000
```

To keep the command around, run `npm install -g killx`. Then use `killx` alone to pick from a list of every port in use.

## Stop the server that keeps coming back

Tools such as `npm run dev` start your server from another process, which may start it again. Add `--tree` to stop them together.

```bash
killx 3000 --tree
```

```text
✓ Killed process tree for :3000 (root npm PID 16807)
```

You see the processes and confirm first. killx stops at your terminal, your editor, and anything it is running inside. To look without stopping anything, run `killx trace 3000`.

Not sure you need it? If the port is taken again after a normal `killx 3000`, killx tells you and suggests what to run.

## Start on a free port every time

`run` frees the port, waits until it is really free, then starts your command. It works well in `package.json`:

```json
{
  "scripts": {
    "dev": "killx run 3000 -- vite"
  }
}
```

Ctrl+C reaches your command, and its exit code is passed on.

## Clean up one project

`killx dev .` stops the dev servers of the project you are in and leaves your other projects running. Without the dot, it covers every dev server on your machine.

## And the rest

| Feature                  | Details                                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Docker**               | Stops the container that publishes the port, not Docker itself. Works with OrbStack and Rancher Desktop too |
| **Several at once**      | Takes lists and ranges, such as `killx 3000 5173` or `killx 3000-3010`                                      |
| **Asks when it matters** | Confirms before stopping several processes, or one that is not yours                                        |
| **Free ports**           | `killx free 3000` prints the next port nothing is using                                                     |
| **Waiting**              | `killx wait 5432 --occupied` returns once your database is listening                                        |
| **Scripts**              | JSON output and [exit codes](#exit-codes) you can rely on                                                   |

## Commands

| Command                         | What it does                                             |
| ------------------------------- | -------------------------------------------------------- |
| `killx`                         | Pick from the ports in use                               |
| `killx <ports...>`              | Stop what is listening on those ports                    |
| `killx run <ports...> -- <cmd>` | Free the ports, then run a command                       |
| `killx trace <port>`            | Show which process started which                         |
| `killx dev [dir]`               | Stop dev servers, in one project if you name a folder    |
| `killx check <port>`            | Say if a port is free. Exits with `1` if not             |
| `killx info <port>`             | Show the process, user and command                       |
| `killx list [range]`            | List the ports in use                                    |
| `killx free [port]`             | Find a free port, starting at `3000` or the one you give |
| `killx ps [query]`              | Search processes. Add `--kill` to stop the matches       |
| `killx wait <port>`             | Wait until a port is free, or in use with `--occupied`   |
| `killx watch <port>`            | Print each change until you press Ctrl+C                 |
| `killx update`                  | Check for a new version, and offer to install it         |

## Options

| Option                | Default | Purpose                                                       |
| --------------------- | ------- | ------------------------------------------------------------- |
| `-t`, `--tree`        | Off     | Stop the whole process tree                                   |
| `-f`, `--force`       | Off     | Stop at once, with no time to clean up                        |
| `--timeout <seconds>` | None    | Force it if it has not stopped by then. For `wait`, give up   |
| `-y`, `--yes`         | Off     | Skip the confirmation. Needed in scripts when killx would ask |
| `--cwd <path>`        | None    | The project folder for `dev`                                  |
| `--interval <ms>`     | `1000`  | How often `watch` looks                                       |
| `-j`, `--json`        | Off     | Print JSON                                                    |
| `-q`, `--quiet`       | Off     | Print only errors                                             |
| `--no-update-check`   | Off     | Do not look for a new version                                 |

Run `killx --help` for the full list.

## Exit codes

| Code | Meaning                                                |
| ---- | ------------------------------------------------------ |
| `0`  | It worked                                              |
| `1`  | Something went wrong, or `check` found the port in use |
| `2`  | The command or port is not valid                       |
| `3`  | Nothing was found                                      |
| `4`  | You do not have permission                             |
| `5`  | The process did not stop                               |

`killx run` exits with the code of your command.

## Good to know

- killx asks a process to stop first. If it does not, you get an error, and you choose between `--timeout` and `--force`.
- If a container tool holds a port but killx cannot find the container, it stops there. `--force` overrides that and can stop the tool itself.
- On a Mac, ports 5000 and 7000 often belong to AirPlay Receiver. killx leaves macOS services alone unless you add `--force`, and tells you where to turn AirPlay off.
- `killx run` frees its ports without asking.
- Processes of other users need `sudo`.
- On Windows, killx cannot read a process's folder, so `killx dev .` relies on the command and may miss servers.
- killx contacts the npm registry to look for updates. Set `KILLX_NO_UPDATE_CHECK=1` to turn that off.

## Links

[Website](https://killx.js.org) · [Changelog](https://github.com/kiron0/killx/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/kiron0/killx/issues) · [MIT license](https://github.com/kiron0/killx/blob/main/LICENSE)
