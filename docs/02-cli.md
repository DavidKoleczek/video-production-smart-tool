# CLI Reference

The CLI is a thin wrapper over the [library](01-library.md): one command per capability, taking the same arguments under the same names.
What each argument means and what a capability returns or raises is documented there. This page covers only what the CLI adds.

`video-production --version` (or `-V`) prints the distribution name and its installed version.

## Help

```
video-production -h                 terse summary for a person: the commands, a line each
video-production --help             the tool's skill, written for an agent driving it
video-production <command> -h       terse summary of one command: its arguments and defaults
video-production <command> --help   that command's skill, written for an agent about to call it
```

`--help` on the tool prints what `lib.skill()` returns and on a command what `lib.skill("<command>")` returns; the CLI adds nothing of its own.

