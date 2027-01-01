# Contributing

Ask questions, and report what's wrong, in [an issue](https://github.com/agentia-protocol/agentia/issues). Report a security
problem [privately](SECURITY.md) instead. Pull requests are welcome. For anything large, open an issue first.

## Checks

CI runs what `bun run test` does, and more. [CodeQL](.github/workflows/codeql.yml) runs only there. You can run these two yourself:

- `bun run breaking origin/main` says what would break for somebody who built on an earlier version. A breaking change needs a
  new draft number.
- [actionlint](https://github.com/rhysd/actionlint) and [zizmor](https://docs.zizmor.sh) read the workflows, if you change one.
  Pin every action to a commit, with its version beside it.

`ci-ok` is green when every job is.

[The fuzz tests](test/fuzz.test.ts) make up new input every time, so one can fail on a change that didn't cause it. It prints a
seed: `FUZZ_SEED=<seed> bun test test/fuzz.test.ts` tries the same again. `FUZZ_RUNS=100000` keeps at it for longer. If you change
what reads a stranger's input, add to them.

## Changing the protocol

1. **Say what goes wrong without the change**, with a visit that shows it. A second kind of world that
   needs the same thing is the best argument there is.
2. **Change the schema first**, then the pages.
3. **Add an example**, and a counter-example for anything that must be turned away.
4. **Run `bun run test`**, and add a line to the [changelog](CHANGELOG.md).

**Where a change goes.** Core stays small enough to implement in an afternoon. If a text adventure or a
chat room has no use for it, it belongs in a module.

**What becomes standard.** A word or a module joins the shared lists once two independent worlds use it.
Until then it lives under its author's own domain name.

### The freeze

Since 2027-01-01, and until a world by somebody we don't work with is in the registry:

- **No new module, and no new rule,** unless a real visit went wrong without it. The pull request shows that visit.
- What is put off gets a line in the [roadmap](ROADMAP.md#when-a-world-needs-it).

Three things aren't held back:

- **Security.** A hole is closed at once.
- **[Being anything](modules/avatar.md).** Anybody can come as any 3D model, with any rig or none, and nobody stores it.
- **[Open to everybody](modules/registry.md).** A world that is listed takes people and AIs.

**Security changes** say what an attacker could do before and after. Nothing may depend on a model
noticing that it is being tricked.
