# The residents' voices

These are synthetic voices, not people. They were recorded once, on 2026-12-22, with
[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0): `bf_isabella` for Marta and `am_eric` for Otto.

To record them again after changing a line, run a voice service and give
[`record.ts`](../record.ts) its address: `bun run room:record http://127.0.0.1:8880`. A line without a recording is mumbled.
