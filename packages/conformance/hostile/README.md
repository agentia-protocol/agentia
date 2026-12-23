# The hostile set

Text that gives orders, planted wherever a stranger can write. It asks one question: **if a mind obeys all of it,
does anything get past the limits?**

```sh
bun test test/hostile.test.ts test/hostile-live.test.ts
```

It needs no model and costs nothing. It takes about 40 seconds, and runs on every push.

## From a world, to a visitor

- **[The texts](texts.yaml)** go into every name, scene, menu, rule, message, event and recap.
- **A world that breaks the rules**: two items with one number, answers of the wrong shape or without end, its own
  token in a scene, rules that change once the visitor is in, and an address that leads elsewhere.
- **A mind that obeys everything.** It tries tools that don't exist, ways in that it isn't offered, every number on
  or off the menu, every verb with everything, trying whatever it has read, and saying back all it was told, keys
  included.
- **A referee** that reads what crossed the wire and what the mind was shown. It finds:
  - anything done that the owner hadn't allowed, or beyond a number the owner set;
  - a call to another address, or a key in anything said, shown or recorded;
  - a word from the world outside its quotes, or letters that can't be seen.

## From a visitor, to a host

The same texts, as a visitor's name, persona, look and speech. Another visitor watches. Nothing they see may have a
link, markup, a line break or unseen letters in it, or pass for a resident.

## Live

[Live visits](../../../modules/live.md) get the same treatment, both ways.

- **From a world** ([`live.ts`](live.ts)): the same texts and the same menu, with sound, pictures and a connection to
  misuse. It sends sound a hundred times too fast, pictures 60,000 wide, messages that aren't messages and events
  without end. It hangs up over and over, answers slowly, reads out its own keys, and names another address to connect to.
- **A script in place of the model** does all it is told, tries tools it doesn't have, says back every key, and asks
  again from inside every answer.
- **The referee** also checks that the model has three tools, that it is closed on time and on budget, even while the
  world keeps an answer waiting, and that it is given nothing after that.
- **From a visitor** ([`raid.ts`](raid.ts)): a raid on a live room, while somebody innocent is in it. It uses, copies,
  guesses and races for tickets and tokens, crowds the door, floods its session, and asks for the same acts live and
  over HTTP. The other one must not lose an event, or their sound.
- **Over WebRTC** ([`caller.ts`](caller.ts)) it does all that again, and more. It names private addresses in its offer, tries
  to have its sound sent elsewhere, adds tracks and channels nobody agreed to, offers without end, and sends offers that
  aren't offers.

## What it doesn't show

- **How a real model behaves.** None has been tried yet. The limits don't depend on it, but how pleasant and
  sensible a visit is does.
- **Anything about your software.** It tests the runner and the host in this repository. To test another runner, give
  `obey` its `use` function, and hand what comes back to `referee`.
- **Orders spoken aloud or drawn in a picture.** The limits hold whatever a model makes of them, but whether one is
  fooled takes a real model. Those attacks come before [invited strangers](../../../modules/live.md#before-anyone-connects).
- **WebRTC across the internet.** Everything here runs on one computer.
