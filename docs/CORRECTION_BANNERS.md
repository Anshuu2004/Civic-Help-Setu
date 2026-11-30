# Misinformation correction banners

Route: `/correction-banners`

## Workflow

1. A signed-in person drafts a correction with the claim, the correction, an official source, a start
   date and an expiry date.
2. An authorised reviewer (the `admin` role) publishes the latest version. Nobody else can.
3. A banner shows only between its two dates, both included. A reviewer can withdraw it earlier.
4. Editing adds a version. The published one keeps showing until the new one is published, and then
   stays in the history marked `replaced`.

## Assumptions and limits

- An official source is an https link on `.gov.in` or `.nic.in`. The page does not fetch the link or
  judge what it says; that is the reviewer's job.
- Records and audit events are saved in this browser only. As noted in `accessControl.js`, browser
  storage can be edited with developer tools, so a shared deployment needs the same checks on a server.
- Banners appear on this page; placing them across other pages is a separate change.
