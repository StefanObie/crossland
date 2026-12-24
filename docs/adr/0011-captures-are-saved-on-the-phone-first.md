# Captures are saved on the phone first, in an ordinary web page

A Capture is written to the phone's own storage (Dexie) when the Timekeeper presses or the Placer scans, and is sent to the server in the background. The main reason is speed: a press must never wait for the network. It also means that a signal that drops during a Race loses nothing.

The phone makes the id of each Capture, a ULID, before the server has seen it. Sending the same Capture twice therefore can't create a second one. An id made by the server would only exist after a round trip.

The app stays a web page. We considered a native app and rejected it: a browser already gives us the camera, and nobody has to install anything on race day. The one thing we give up is using the phone's volume buttons as the Timekeeper's button, because browsers don't pass those presses on to a page. The Timer screen has a large button that vibrates instead. If that proves unreliable, a Bluetooth clicker acts as a keyboard, which a web page can listen to.

## Consequences

- The screens never wait for the network before they confirm a Capture. Operator notes and the start of a heat are saved on the phone first too.
- **Opening or reloading a page needs signal**, because there is no service worker. The maintainer judged the mobile signal good enough at every venue (December 2026), so we don't build one. A venue with weak signal would reopen this.
- A Capture can arrive after its Race has Closed. ADR 0001 says what happens then.
- The phone and the server can hold different copies of a Capture. It only ever changes by being voided (ADR 0006), so it is voided if either copy is. Sending a Capture that isn't voided therefore never overwrites the server's copy.
