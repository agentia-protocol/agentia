# Changing the protocol

1. **Say what goes wrong without the change**, with a visit that shows it. A second kind of world that
   needs the same thing is the best argument there is.
2. **Change the schema first**, then the pages.
3. **Add an example**, and a counter-example for anything that must be turned away.
4. **Run `bun run test`**, and add a line to the [changelog](CHANGELOG.md).

**Where a change goes.** Core stays small enough to implement in an afternoon. If a text adventure or a
chat room has no use for it, it belongs in a module.

**What becomes standard.** A word or a module joins the shared lists once two independent spaces use it.
Until then it lives under its author's own domain name.

**Security changes** say what an attacker could do before and after. Nothing may depend on a model
noticing that it is being tricked.
