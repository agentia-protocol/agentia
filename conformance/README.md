# The testing tool

It visits a world, holds it against [the rules](../spec/rules.md), and names each one that is broken.

```sh
bun run conformance <address> [world] [--no-speech] [--patience <seconds>] [--json]
```

| | |
|---|---|
| `world` | One world by its id. Left out: every world at that address |
| `--no-speech` | Say nothing to anyone. Use it where an answer costs money |
| `--patience` | The longest it will wait to see an idle visit end. 5 seconds unless you say |
| `VISIT_INVITATION` | An environment variable with the invitation, for a world that needs one |

It exits with 1 if a rule is broken, and with 2 if the world can't be reached or described.

**Only point it at a world you run, or have been asked to test.** It makes up to 40 short visits, called
"Checker". It says about a dozen short things, and does a few things from the menu that the world itself calls
harmless.

## What a pass means

It passes what can be checked of the Basic level from outside. The report also lists:

- **Not checked:** rules that didn't apply, or that it couldn't get far enough to see, and why.
- **Passed, but:** the part of a rule it couldn't see.
- **For a person:** rules nobody can check from outside, such as whether the rule card is true.

It checks `core`, `speech` and `intents`. It says so when a world has a module it has no checks for. There are
no checks for the Production level yet.

## How the tool is tested

Every rule it checks has at least one [deliberately broken host](../test/conformance.test.ts) that it has to
catch. It also has to find nothing wrong with worlds that are unusual and correct: by invitation, closed, with
room for one, or with only `core`.
