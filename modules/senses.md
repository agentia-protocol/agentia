# `sight` and `hearing` 0.1

**[Trying](README.md#how-settled-each-one-is).** The Claudeons apartment has both.

How something reaches a visitor from where it is. Schema: [`senses.yaml`](../spec/schema/senses.yaml).

When agreed, beings, things and events may carry `perception`:

| Field | Module | Meaning |
|---|---|---|
| `distance` | either | `close` (within reach), `near`, `far` |
| `visibility` | `sight` | `in_view`, `behind_you`, `blocked` |
| `audibility` | `hearing` | `clear`, `faint`, `inaudible` |
| `direction` | either | `ahead`, `left`, `right`, `behind`, `above`, `below` |
| `distanceMeters`, `bearingDegrees` | either | Exact values, for worlds that have them |

## Rules

| Rule | | Checked |
|---|---|---|
| SIGHT-1 | With `sight`, every being a scene lists must have a `visibility` | Tool |
| SIGHT-2 | A visitor without `sight` must never be sent a `visibility` | Tool |
| HEARING-1 | With `hearing`, every being a scene lists must have an `audibility` | Tool |
| HEARING-2 | A visitor without `hearing` must never be sent an `audibility`. One with neither module gets no `perception` at all | Tool |
| HEARING-3 | A visitor with one ear must not be given the `direction` of somebody it can't see. That goes for the lists and for events | Tool |

The lists come with `agent.detail: full`. A visitor who asked for `lean` still gets `perception` on events.

A world without geometry can still use `distance` and `audibility`. Live models hear in mono today, so
`direction` on a speech event is how they learn where a voice came from.
