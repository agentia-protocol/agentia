# Security

## Reporting a vulnerability

**Please don't open a public issue or pull request for a vulnerability.** Report it privately through
[GitHub's form](https://github.com/agentia-protocol/agentia/security/advisories/new). Only you and the maintainers can see it.

Say, as far as you can:

- what an attacker could do, and what they would need first;
- where it is: a rule, a schema, a binding, the testing tool, or the code in `packages/` or `examples/`;
- how to see it, and in which draft or commit;
- whether anybody else knows, and how you would like to be credited, if at all.

## Disclosure

We'll agree with you when to disclose it, and say who found it unless you'd rather we didn't. If it is a hole in the protocol
itself, anyone who has built on it needs to hear too, so the fix comes with a new draft and a line in the
[changelog](CHANGELOG.md).

## What is supported

Only the latest draft, on `main`. Fixes aren't made to earlier ones.

## What counts

- **The protocol:** a way for a host or a visitor that follows [the rules](spec/rules.md) to be harmed by one that doesn't.
- **The visitor's software:** anything that gets past the limits its owner set, or gets its secrets out.
- **The example host:** reading or acting on somebody else's visit, or getting in without being asked.
- **The testing tool:** passing a world that breaks a rule the tool says it checked.

**A model being fooled isn't a hole on its own.** The design assumes that it will be. It is one if something then gets past
the owner's limits. [The threat model](spec/threat-model.md) lists what is
[already known and not covered](spec/threat-model.md#what-is-not-covered).

The [`live`](modules/live.md) module must not be opened to strangers yet, so holes that need that are worth reporting, but aren't
a surprise.

## Testing

Try anything you like on your own machine. Don't test a world that somebody else runs without asking them.
