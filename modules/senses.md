# `sight` and `hearing` 0.1

How something reaches a visitor from where it is. Schema: [`senses.yaml`](../spec/schema/senses.yaml).

When agreed, beings, things and events may carry `sensed`:

| Field | Module | Meaning |
|---|---|---|
| `near` | either | `close` (within reach), `near`, `far` |
| `seen` | `sight` | `in_view`, `behind_you`, `blocked` |
| `heard` | `hearing` | `clear`, `faint`, `no` |
| `dir` | either | `ahead`, `left`, `right`, `behind`, `above`, `below` |
| `metres`, `bearing` | either | Exact values, for spaces that have them |

A visitor with one ear isn't given a `dir` for something it only hears.

A space without geometry can still use `near` and `heard`. Live models hear in mono today, so `dir` on
a speech event is how they learn where a voice came from.
