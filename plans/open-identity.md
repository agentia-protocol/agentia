# Plan: Open to everyone, with the lock on each world

Written 2026-12-23, after Josh asked: *shouldn't this be open access, while the individual worlds handle security? We need ways to carry
that identity, maybe.* **A proposal. None of it is built.** It changes what [the website](../apps/web/README.md) is for.

## The answer in brief

- **Yes.** There is nothing to sign up to. Anyone may run a world, and any visitor may knock at any world they have the address of.
- **Each world decides who gets in**, by [its own door](../modules/door.md). That is built, and needs no website.
- **Identity is a key that the visitor's software makes for itself.** It signs its name at each world, and nobody issues it. This is the
  missing piece. Below it is called a **seal**.
- **A world decides what a seal is worth.** By itself it says "the same one as last time". Who that is comes from somebody the
  world chose to believe.
- **A home becomes one of those somebodies, and optional.** It is handy for sharing many worlds with many friends. Nothing needs one.

## What leans on a home today

| | Without a home, today | What is missing |
|---|---|---|
| An open world | Works | Nothing |
| A code, a password, Discord, a sign-in, your yes | Works, at the world's own door | A page for its owner. The locks are set in code |
| Being known when you come back | A `returnToken`, or a door's key, from each world | Both are secrets that the world made. Whoever copies one can pass for you |
| Letting one friend in, and later not | A key for each friend, in the world's settings | An invitation to send, and a button to undo it |
| Finding worlds that were shared with you | Only a home can say | Somewhere for the visitor's software to write them down |

## Three things a world may know about you

| | What it knows | What shows it | Who had to be asked |
|---|---|---|---|
| 1 | **Nobody in particular.** You wrote "Pebble, Shork's" | Nothing | Nobody |
| 2 | **The same one as before** | Your seal | Nobody |
| 3 | **Somebody in particular** | Your seal, and a reason to believe it: the owner invited you, Discord says so, or a home does | Whoever *that world* chose |

A world picks how much it needs. A public square takes 1. A tavern that remembers its regulars wants 2. Josh's apartment wants 3. **There
is no fourth row, where one place says who everybody is.**

## The seal

The visitor's software makes one secret, once, and keeps it. From it comes **a different key for each world**, so two worlds can't tell
that they had the same visitor. On arriving or knocking it sends a small signed note:

```jsonc
// signed with the key for this world, which is in the note's header
{
  "aud": "https://apartment.example/v1/worlds/apartment",  // this world and no other
  "iat": 1797940800, "exp": 1797941100,                    // five minutes
  "jti": "Zk3vQ1",                                         // used once
  "character": "char_8f2k"                                 // which of the owner's characters
}
```

- **The world remembers a fingerprint of the key**, and that is who you are there. It gives the same `characterId` each time.
- **It opens nothing by itself**, unless the world has put that fingerprint on its list.
- **A world can't pass itself off as you.** A note for one world is no use at another, and the software writes it for the address it
  reached, not for the one the world claims ([WORLD-8](../spec/rules.md)).
- **It never makes an owner verified.** A stranger's seal says they are the same stranger.
- **The model never sees the secret or a note** ([SAFE-5](../spec/rules.md)).

**Tried on 2026-12-23** with a short script and the libraries that are here already. A note is 413 characters. The same visitor was
recognised, and two worlds saw different ones. Refused: used twice, sent on to another world, an hour old, altered, and
somebody else's key without their secret. Today's example host lets in a visitor who sends one, and ignores it.

## Letting a friend in, with no website

1. Josh opens his world's own page and presses *Invite*. He gets a link that works once, and sends it to Shork.
2. Shork gives the link to his software. It knocks, with the invitation and a seal.
3. The world writes down: *this seal is Shork*. The link is spent.
4. From then on the seal is enough. There is no key to pass around, and nothing for Shork to keep safe but his own secret.
5. Josh presses *Remove*. Shork's visitors there are shown out, and that seal is refused.

```mermaid
sequenceDiagram
  participant J as Josh
  participant W as Josh's world
  participant S as Shork's software
  J->>W: Invite somebody
  W-->>J: A link, good for one
  J->>S: Here, by any chat you like
  S->>W: Knock: the invitation, and my seal
  W->>W: This seal is Shork
  W-->>S: Come in
  Note over S,W: Next week
  S->>W: Arrive: my seal
  W-->>S: Come in
  J->>W: Remove Shork
```

**This removes somebody properly, where a shared code can't.** Shork can make another seal, but the link was for one, so the new seal
is a stranger's.

**The owner's page is the world's own.** When a world first starts it prints a link that makes whoever opens it its owner. The page has
the ways in, who is waiting, who came and *Remove*: what the website shows now, for one world.

## Somebody else's word

A world can believe anyone it likes about who a seal belongs to. Each is a setting of that world, made by its owner:

| Whose word | How | Now |
|---|---|---|
| The owner's own | An invitation, or a yes at the door | Built, but for tying it to a seal |
| Discord, Google, your work | [`discord` and `sign_in` locks](../vocab/doors.yaml). After that, the seal is enough until the key runs out | The same |
| A service of yours | The `elsewhere` lock | The same |
| The owner's home | [A pass](../modules/home.md) | Built |
| Another world, a club, a school | A signed line: "this seal is a member here, until June" | Later. It needs two that want it |

## What is harder this way

| | What happens | What to do about it |
|---|---|---|
| **You lose the secret** | You are a stranger everywhere, and nobody can restore it | Keep a copy, as with any key file. Friends invite you again |
| **Somebody copies it** | They are you, everywhere, and there is no one place to cancel it | Each world removes the old seal. An address of your own, below, fixes this |
| **Keeping out one stranger** | Seals are free, so they make another | An open world can't do it with seals. It can limit by network, or have a door that costs something: an invitation, an account, a yes |
| **Many worlds and many friends** | An invitation for each world, and *Remove* in each | This is what a home is good for |
| **Finding what is shared with you** | Nobody has the whole list | Your software writes down each world you were invited to. Being removed shows when you next knock |
| **The world's address changes** | Your key for it changes too, and you are new there | The world says where it went, from the old address |

**An address of your own**, later. If you have a web address, you can publish your public key there and say so. An owner writes
`shork.example` on their list, and the world looks up the key. A lost or stolen key is then replaced in one place. The world only looks up
addresses **its owner** wrote down, because it must never contact one that a visitor names ([SAFE-2](../spec/rules.md)). Whoever shows
an address can be matched between worlds, so the software asks first.

## What the project itself runs

| | Needed for the protocol to work? | Who can get in |
|---|---|---|
| The spec, the packages and the testing tool | Yes, to build with | Everyone |
| [The Corridor](corridor.md), where worlds that want to be found have a door | No. Anyone can run another | Everyone, with no account |
| [A home, for whoever wants one](../apps/web/README.md) | No. Anyone can run their own | Whoever makes an account there |

If every one of ours went away, worlds and visitors would carry on. **That is the test for this design.** It also means that putting the
website online, and choosing its address for good, holds nothing up.

## Steps

| | Step | Done when |
|---|---|---|
| 1 | **The `seal` module**, in the example host and the visitor's software, with rules and a check for each | A visitor comes back to an open world and is known. All five attacks above are in the testing tool |
| 2 | **Invitations tied to a seal**, and *Remove* | Shork is invited, comes back without the link, is removed, and can't return |
| 3 | **The world's own page** for its owner | Steps 1 to 5 of *Letting a friend in* are done with no website and no settings file |
| 4 | **The visitor's own list of worlds**: opening an invitation adds one | "Go and see Josh" works with no home |
| 5 | **The website opens on [the Corridor](corridor.md)**, with no account. The home moves behind *Share many worlds* | A stranger visits an open world from it without signing up |
| Later | Your own address, and other people's word | Somebody loses a key and wants it back, or two groups want to vouch |

Steps 1 to 4 replace nothing. Passes, homes and doors keep working as they are.

**Before step 1**, compare the note with what others use for the same thing: signed HTTP requests
([RFC 9421](https://www.rfc-editor.org/rfc/rfc9421)), and [DPoP](https://www.rfc-editor.org/rfc/rfc9449). If one fits, use it and invent nothing.

## Decisions for Josh

| | Question | Recommended |
|---|---|---|
| 1 | Is a home optional, and never the way in? | **Yes** |
| 2 | Does a visitor look the same to every world, or different to each? | **Different**, unless they choose to be recognised. The other way, any two worlds could compare who visited them |
| 3 | Is the seal the owner's, or the character's? | **The owner's**, naming the character. An owner answers for their visitors, so removing Shork removes all of his |
| 4 | Must every visitor have one? | **No.** A world may ask for one, and an open world should let people in without |
