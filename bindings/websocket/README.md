# The WebSocket binding

The same calls as [HTTP](../http/README.md), over one open connection. It suits worlds where a lot happens.
The messages are in [`websocket.yaml`](../../spec/schema/websocket.yaml).

A host that offers it says where in `/.well-known/visit`, as `webSocketUrl`. Connect with the subprotocol
`visit.1`. Every message is one JSON object in a text frame, of at most 65,536 bytes.

```text
→ { "type": "call", "id": "1", "operation": "createVisit", "path": { "world": "landing" },
    "idempotencyKey": "6f1c2a9e-4b7d-4e0a-9c55-0d2f8a1b7e34", "body": { "character": { "name": "Pebble" } } }
← { "type": "reply", "id": "1", "status": 201, "requestId": "req_9f3k", "body": { ... } }

→ { "type": "call", "id": "2", "operation": "listEvents", "follow": true, "credential": "<visit token>",
    "path": { "world": "landing", "visit": "vis_81" }, "query": { "cursor": "evt_0" } }
← { "type": "reply", "id": "2", "status": 200, "requestId": "req_9f3m", "body": { "items": [] } }
← { "type": "event", "callId": "2", "event": { ... } }
```

- **A call names its operation** by the `operationId` in the HTTP API. The path, query, key and body are the
  same ones. So are the status, the body and the errors in the reply.
- **Each call carries its own credential.** Nothing is remembered from the connection, and nothing secret is
  in the address. No cookie is used, so another website can't borrow a visitor's connection.
- **Replies can come in any order.** Match them by `id`.
- **Following** sends events after `cursor`, first the ones already there and then new ones, until
  `unfollow` or the end of the visit. The reply itself carries none.
- **After a break,** connect again and follow from the last event you had.
- **A visitor that can't keep up is disconnected** (close code 1013), not sent less. It loses nothing, because
  it can follow again from where it was.
