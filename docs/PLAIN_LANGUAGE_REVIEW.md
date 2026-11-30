# Plain language guidance review

Route: `/plain-language-review`

## Signals

| Signal | Rule |
| --- | --- |
| Long sentence | More than 20 words |
| Possible passive voice | A form of "to be" followed by a word ending in -ed or -en, or paid, made, sent, held, told, done |
| Formal word | A word in the `SIMPLER` list |
| Unexplained short form | 2 to 6 capital letters never written as `(ABC)` in the text |

These are English-only hints. They can be wrong, give no score, and never change the text.

## Review

The original is stored unchanged beside the revision. A reviewer with the `admin` role who did not
write it must confirm meaning and source alignment, plus changed numbers and dates when they differ.
The end state is "approved, not published": nothing on the site is updated.

## Data handling

Text is processed and saved in this browser only and is not sent anywhere. The page asks people not
to paste personal details. Browser storage can be edited with developer tools, so a shared deployment
needs the same role checks on a server.
