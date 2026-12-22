# `sight` and `hearing` 0.1

How something reaches a visitor from where it is. Schema: [`senses.yaml`](../spec/schema/senses.yaml).

When agreed, beings, things and events may carry `perception`:

| Field | Module | Meaning |
|---|---|---|
| `distance` | either | `close` (within reach), `near`, `far` |
| `visibility` | `sight` | `in_view`, `behind_you`, `blocked` |
| `audibility` | `hearing` | `clear`, `faint`, `inaudible` |
| `direction` | either | `ahead`, `left`, `right`, `behind`, `above`, `below` |
| `distanceMeters`, `bearingDegrees` | either | Exact values, for worlds that have them |

A visitor with one ear isn't given a `direction` for something it only hears.

A world without geometry can still use `distance` and `audibility`. Live models hear in mono today, so
`direction` on a speech event is how they learn where a voice came from.
