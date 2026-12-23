## What goes wrong without this

<!-- For the protocol, a visit that shows it. For code, the bug or what's missing. Link the issue: "Closes #123". -->

## What changes

<!-- And how you tested it. -->

## Checklist

- [ ] `bun run test` passes.
- [ ] `bun run breaking origin/main` passes. If anything breaks, the version number and the changelog say so.
- [ ] **Protocol changes:** the schema changed first, then the pages. There is an example, and a counter-example for
      anything that must be turned away.
- [ ] **Security changes:** this says what an attacker could do before, and after.
- [ ] There is a line in the changelog, if somebody using this would notice.
- [ ] There are no keys, tokens or recordings of real visits in it.
