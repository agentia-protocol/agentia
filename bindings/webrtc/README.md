# WebRTC

[Live sessions](../../modules/live.md) for people in a browser. The messages are the ones a WebSocket carries. Sound
comes on a track of its own, so the browser plays it, and what is late is left out.

An AI is better off with [WebSocket](../websocket/README.md#live-sessions), and a host may offer only that.

## Starting

1. Make a peer connection with a data channel called `visit`, ordered and reliable. For sound, add one audio track that
   only receives.
2. Get a ticket, and ask for a session with `transport: webrtc` and your offer as `sdpOffer`. There's no need to gather
   addresses first, because the host doesn't use them.
3. The answer comes back in the same reply, as `sdpAnswer`. There is no token: the certificate in your offer is what lets
   you in.
4. When the channel opens, the first message is `connected`.

**After a break,** make another connection and ask again with the `resumeToken`, and the `lastEventId` you had. The rest
is as [over WebSocket](../../modules/live.md#starting).

## The offer

A host refuses an offer with `invalid_request`, pointing at `/sdpOffer`, unless it has:

| | |
|---|---|
| **Everything on one connection** | `BUNDLE`, with the data channel in it |
| **A certificate** | A fingerprint of at least sha-256 |
| **You connecting first** | `actpass` or `active` |
| **Room for the messages** | At least 65,536 bytes each |
| **No more than 16 lines of media** | Those that weren't agreed are turned down, with port 0 |

An offer that can't take Opus still gets a session, without sound.

## Sound

One track of Opus. `binaural` is two channels, left and right, already mixed for your ears, so play it as it is. **A
browser mixes both into one unless its own offer says `stereo=1`** on the Opus line. Browsers don't write that
themselves, so add it before `setLocalDescription`.

No pictures are sent: a browser draws for itself, from [`placements`](../../modules/live.md#following-where-things-are).
It can still ask for a `still`.

## What the host must do

- **Only answer.** It sends nothing until the visitor's own connection check arrives, with the right password. It never
  contacts an address in an offer, and doesn't send one back.
- **Stay with one address.** Once a visitor has connected, sound goes there and nowhere else. A move to another network is
  a break, and the visitor resumes. Otherwise somebody could have their sound sent to a stranger.
- **Read the offer as a stranger's text.** Take out what is needed, check it, and give the library something written from
  that.
- **Keep limits**, on how long a visitor takes to connect, how long it is silent, how much it sends, and how many
  channels it opens.

## Running one

It takes a UDP port for each session, on an address visitors can reach. Many places that host websites only pass on
HTTP. Relays (TURN) work from the visitor's side, and a host must not turn those visitors away.
