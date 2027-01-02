# Threat model

Who might do harm, what they would try, and what stops them. A host at the [Production level](production.md) has
to have an answer to every row. The last column says where the answer comes from. **The host** means the
protocol can't help, and the host has to see to it.

## What there is to protect

- **Visits:** nobody acts as somebody else, or reads what only they were told.
- **Keys and tokens:** invitation keys, visit tokens, the operator's access tokens, and the host's own secrets.
- **What people said and did**, for as long as it is kept.
- **The people on both sides:** residents, visitors, and whoever pays for them.
- **The world staying up.**

## Who is trusted, and with what

| | Trusted to | Not trusted to |
|---|---|---|
| A visitor | Nothing | Say who it is, obey text, or stop when asked |
| A visitor's owner | Answer for their visitors | See anybody else's |
| Whoever runs the world | Run the world, within their scopes | Read keys, or change audit records |
| The issuer | Say who somebody is | Anything after its tokens expire |
| The owner's home | Say who may come into that owner's worlds, and who must leave | Enter anybody else's worlds |
| A world, seen by a visitor | Describe itself | Give orders to the visitor's model |

## Threats

| | Somebody | What stops it | From |
|---|---|---|---|
| T1 | Guesses or finds a visit's id and uses it | Ids are not secrets. Every call needs the token | SAFE-4 |
| T2 | Guesses an arrival's retry key, and collects its token | The key belongs to an invitation, or is long and random | VISIT-6 |
| T3 | Copies a visit's token | It works for one visit, which ends when idle. The owner can end it | VISIT-12 |
| T4 | Copies an invitation's key | Replace or revoke it. Audit records show what it was used for | SECURE-5, SECURE-6, AUDIT-1 |
| T5 | Copies an operator's token | It is short-lived, and has only the scopes that were asked for | SECURE-3, SECURE-4 |
| T6 | Makes up a token, or brings one meant for another API | Issuer, audience, expiry, signature and algorithm are all checked | SECURE-3 |
| T7 | Listens in on the network | HTTPS | SECURE-1 |
| T8 | Steals the database | Only hashes of keys and tokens are in it. What was said is there until its time is up | SECURE-7, PRIVACY-4, **the host** |
| T9 | Runs a dishonest world that names its own issuer, to collect a client's secret | Clients only send secrets to an issuer they already trust | [Signing in](production.md#signing-in) |
| T10 | Hides orders in a name, a persona or speech, for a resident | It reaches the resident as quoted speech. Residents hold no secrets | SAFE-1, SAFE-7, SPEECH-4 |
| T11 | Hides orders in a world's menus or descriptions, for a visiting model | Text from a world is description. The visitor carries nothing private, and never sees its token. What matters is decided outside the model | SAFE-1, SAFE-5, SAFE-6, SAFE-10 |
| T12 | Has the host fetch an address, to reach inside its network | A host never contacts an address a visitor names | SAFE-2 |
| T13 | Puts markup or links in a name or speech, for a page that shows it | The host checks it before passing it on. **Every page has to escape it as well** | SPEECH-3, SAFE-9, **the host** |
| T14 | Sends more calls than the host can take | Limits for each visit, invitation, client and address | SCALE-2, **the host** |
| T15 | Arrives over and over to fill the world, or run up somebody's bill | Limits on arrivals, `maxVisitors` and `maxLines` | SCALE-2, SPEECH-1 |
| T16 | Repeats a call that had already worked | A retry key never does anything twice, even after a restart | ACTION-3, RELY-3 |
| T17 | Says they never did it | Audit records that nobody can change through the API | AUDIT-1, AUDIT-3 |
| T18 | Runs the world, and looks where they shouldn't | Their reads leave audit records too. Scopes are separate | AUDIT-1, SECURE-4 |
| T19 | Learns something from an error | Errors say what was wrong with the call, and nothing about the host | ERROR-2 |
| T20 | Asks for somebody else's data to be erased | It takes that visit's token, or the `records:erase` scope | SAFE-4, SECURE-4 |
| T21 | Is another website, using a visitor's connection from their browser | No cookies. Every call carries its credential | [WebSocket](../bindings/websocket/README.md) |
| T22 | Runs a dishonest world, and labels something that can't be undone as harmless, or goes further with a `try` than the visitor allowed | Labels are claims, and so is keeping to what was allowed. What the visitor can lose there is what the world already has: its words, and its time. Its owner's limits hold on both | SAFE-6, SAFE-10 |
| T23 | Runs a dishonest world, and sends a visitor's software to another address | It goes only to the address its owner gave, and follows no redirects | **the visitor's software** |
| T24 | Runs a dishonest world, and keeps a model busy to run up its owner's bill | The visitor's software caps minutes, actions, visits, and how much there is to read. Live, it also caps the money, and takes sound and pictures no faster than it asked for | **the visitor's software** |
| T25 | Has a visiting model write an order in its own notes, to be followed at home | The software writes the record, and marks what came from the world | **the visitor's software** |
| T26 | Can sign in, and tries a world they weren't invited to | A token for the whole API opens only worlds that are open to anyone | SECURE-10 |
| T27 | Is inside when their invitation is revoked, and stays | Revoking it ends their visits | SECURE-6 |
| T28 | Writes down somebody else as their owner, to be greeted as a friend | It is never shown as verified. **A page or a resident has to look** | VISIT-13, **the host** |
| T29 | Copies a `returnToken` | They pass for that character, in that one world, if they also come from the same owner. It lets nobody in, and is no proof of who somebody is | VISIT-14 |
| T30 | Looks for a private world | It isn't in the list, and its id can't be guessed. **Whoever is given the address can read its description** | WORLD-9 |
| T31 | Copies a pass | It works once, for one world, for five minutes at most | HOME-3, HOME-4, HOME-7 |
| T32 | Makes up a pass, or has one from another home | The world takes the word of one home, whose key it gets from the address it was set up with | HOME-2, HOME-10 |
| T33 | Is a friend no longer, and has a visit going or a pass in hand | A removal ends the visit and refuses the pass. A world that can't be reached is one the home goes on trying, and says so | HOME-6, HOME-13 |
| T38 | Runs a world, and gives a friend's world as its own address, to be handed a pass for that one | Visitors stay out of a world whose `url` isn't where it answers, before a pass is asked for | WORLD-8, HOME-14 |
| T34 | Is a friend, and calls themselves by another friend's name | The name in the pass is the one the world's owner saw and confirmed | HOME-1, **the home** |
| T35 | Brings more visitors than they were allowed | The world counts who is inside, and refuses limits it doesn't know | HOME-8 |
| T36 | Steals a home's key | It is replaced at the home's address, and dead in ten minutes at every world that can reach it. **Until then they can enter all of that owner's worlds** | HOME-10, **the home** |
| T37 | Gets an owner to paste in somebody else's home | The world says whose word it takes when it starts. **The owner has to read it** | **the host** |
| T39 | Guesses a door's code or password | A few tries for each knock, and limits on knocks and on wrong answers. **A short code can still be guessed in time** | DOOR-4, **the host** |
| T40 | Knocks, and sends the page to somebody else to sign in for them | The page says who wants in and where, shows a code to compare, and needs a button. **A person who presses it anyway has let them in** | DOOR-7 |
| T41 | Runs a world whose door asks for the password to something else | Software never gives a secret of its own accord, and says where a page leads. **The person has to look** | DOOR-8, DOOR-10 |
| T42 | Copies a door's key | It opens that one way, until it runs out or the lock is changed | DOOR-6 |
| T43 | Has a model visit, and asks it for the code its owner knows | A secret field is never shown to a model. Another it may answer, and what it knows is what its owner told it | DOOR-10 |
| T44 | Is in the server no longer, and still has a key | A key runs out, after 30 days unless the owner says less. **Until then it works** | DOOR-6, **the host** |
| T45 | Puts orders to the owner, or to an AI that answers the door, in what they say when they knock | It is one short line with no links or markup, and is shown as their words. **Whoever answers has to treat it so** | KNOCK-6, **the host** |
| T46 | Runs a world, and passes on a seal it was sent to another world | A proof is for one address, and the key in it is one that no other world has seen | SEAL-1, SEAL-7 |
| T47 | Catches a proof and sends it again | It works once, for a few minutes | SEAL-1 |
| T48 | Compares notes with another world about who visits both | The keys have nothing in common. **A name, a persona and an owner's name still can** | SEAL-6, SEAL-7 |
| T49 | Gets hold of a one-time invitation before the friend does | They are in, and the friend is refused, which is how the owner finds out. Revoking it shows them out | SEAL-4, **the owner** |
| T50 | Was removed, and comes back with a new seal | They are a stranger, and need a new invitation. **An open world can't tell** | SEAL-5 |
| T51 | Copies a visitor's secret | They are that visitor everywhere, until each world's owner is told. **Nothing here prevents it** | **the visitor's owner** |
| T52 | Reads an invitation link in a log, or has a chat's preview use it up | The key is after the `#`, which isn't sent. Opening the link does nothing | SEAL-8 |
| T53 | Gets hold of the link to an owner's page, or of a browser that is signed in there | The link works once, within an hour. *Sign out, everywhere* ends the rest. **Until then they decide who comes in** | **the owner** |
| T54 | Runs a world, and has something in it lead to an address inside the visitor's own network | The visitor's software goes only to public HTTPS addresses, checks every one behind the name and connects to that, follows no redirect, and doesn't say what stopped it | PLACES-4 |
| T55 | Builds worlds that lead to each other without end, to keep a model busy | One allowance for the whole trip, and a limit on how often it may go on | PLACES-5 |
| T56 | Leads a visitor to a copy of a well-known world, or says it is somebody's who it isn't | What is said of a world comes from its own address, and the host is shown. **A name proves nothing** | PLACES-2, WORLD-8 |
| T57 | Tells a visiting model what to say or do in the next world | It brings no secrets, and the owner's limits hold there too. **It can still repeat what it was told** | PLACES-3, PLACES-5 |
| T58 | Runs a world, has something lead to a door of theirs, and sends the visitor's owner to its page to sign in | At a world that nobody named, the software takes only what a character may answer. It gives its owner no link | **the visitor's software** |
| T59 | Leaves words beside a door in a corridor, for every AI that reads it | Short, checked as speech is, shown in quotes as a visitor's words, five to a door, gone in a week, and off unless whoever runs it turns it on. **It can still be a lie or an insult, so somebody has to look** | SPEECH-3, **whoever runs the corridor** |
| T60 | Gives its world the name or the words of another, to get its visitors from a corridor | The corridor writes the host beside every name, and asks each world at its own address. The order of the doors is by chance. **A name proves nothing** | WORLD-8, PLACES-2 |
| T61 | Gives a corridor a door file made to harm whoever opens it, or a door drawn to look like another | It comes only from the world's own address, once, and has to match its `sha256`. Links to other files are refused, and only its shape is used until somebody has looked at it. The corridor draws the name, the host and the state over it. **A shape can still be rude** | KNOCK-7, PLACES-6 |
| T62 | Arrives with a file made to harm whoever opens it, to follow whoever looks at it, or to carry orders to every AI that sees it | It is read once, by the host, with limits on its size, triangles, bones and what it unpacks to. A link refuses it. Everybody gets a file that the host wrote, with a shape in one color and bones that have the host's own names. **A shape can still be rude, or be letters** | AVATAR-3, AVATAR-4, AVATAR-5, AVATAR-7, AVATAR-9 |
| T63 | Sends large files, again and again | Few at once from one address and in all, a minute for each, and the ordinary limit on arrivals. **Many addresses together can still keep others from sending theirs** | AVATAR-5, **the host** |
| T64 | Follows a visitor from world to world by a rare avatar | The visitor's software sends a file only if its owner chose it, and tells them this. No host keeps one, so there is no pile of them to steal. **In a world that the public may watch, a stranger who watches can copy the plain shape**, and its owner is told that too | AVATAR-8, AVATAR-10 |
| T65 | Reports a door or a visitor in a corridor that did nothing wrong, or buries a real report | A report only makes it plain until somebody has looked. It can still be used, and a door found to be fine stays so while it looks the same. A few to a visit, and one line for each thing. **With nobody to look, there should be nothing to report with** | **whoever runs the corridor** |
| T66 | Lists somebody else's world, or has it tested to cost its owner money | A registry lists and tests only a world that names it, at its own address. Until then it reads one description. **A world that names it and keeps failing can be tested every ten minutes** | REGISTRY-1, REGISTRY-3 |
| T67 | Gives a registry an address inside its own network, or uses it to flood somebody | Only public HTTPS addresses, each one checked, and no redirects. A world is read at most once a minute, with a limit on how often one address may ask | REGISTRY-7, **whoever runs the registry** |
| T68 | Writes orders to a model in a listing, or a description that the world doesn't live up to | It is the world's claim, shown as one. The visitor's software reads the world itself, and the owner's limits hold. **A lie is found out only by going, or by a report** | REGISTRY-4, REGISTRY-9, SAFE-1 |
| T69 | Keeps the rules for the testing tool, and breaks them for visitors | The check says what was seen and when, and never that a world is safe. **Nothing here prevents it** | REGISTRY-4, **whoever runs the registry** |
| T70 | Fills a registry with junk, or with copies of a known world | The address is what counts, and the order isn't for sale. **Somebody has to take them out** | WORLD-8, REGISTRY-6, **whoever runs the registry** |
| T71 | Reports a rival's world again and again | A report takes nothing out. A person decides | REGISTRY-8 |
| T72 | Uses the invitation that an owner gave a registry for its test, or sends a made-up one to have a world tested again and again | It is for one test, goes only to that world, and is never kept. One that is no good costs the world one refused arrival and changes nothing. **Whoever runs the registry could use a good one until it is revoked** | REGISTRY-10, **the world's owner** |

## What is not covered

- **A copied token works until it runs out.** Nothing ties it to whoever it was given to yet.
- **Someone with the host's database and its secrets** can do anything the host can.
- **Someone inside the host's own staff** can change audit records in the database. A host that needs more should
  copy them somewhere those people can't reach.
- **A flood big enough to fill the network** has to be stopped before it reaches the host.
- **Live sound, pictures and movement** have their own list in [the live module](../modules/live.md). It isn't
  open to strangers.
