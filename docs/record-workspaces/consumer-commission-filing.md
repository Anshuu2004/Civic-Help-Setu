# Consumer Commission jurisdiction and case-document readiness (#3162)

Route: `/learn/workspaces/consumer-commission-filing`. Definition: `src/data/recordWorkspaces/consumer-commission-filing.js`. Tests: `src/data/recordWorkspaceTests/consumer-commission-filing.test.jsx`.

## Records
- **Dispute details** (one): goods or services, the value paid as consideration and whether you are sure of it, unfair-contract complaint or not, relief asked for in a line, your district, the district where the cause of action arose, the commission and district you plan to use, and the planned filing date.
- **Opposite party**: a short label (no names needed), role, and the district where it carries on business or has a branch office.
- **Date that may start the time limit**: purchase, defect noticed, your complaint, their refusal or last reply.
- **Document**: the evidence index (title, category, date, original or copy held, invoice amount).
- **Filing objection**: date, subject, the words of the objection, open or answered.
- **Newer limit notification**: only if the limits change after the check date.

## What it works out
Four separate checks, each naming the source version it used:
- **Jurisdiction.** By value: the limits as enacted (District up to ₹1 crore, State up to ₹10 crore) until 29 December 2021, and the Jurisdiction Rules, 2021 (District up to ₹50 lakh, State up to ₹2 crore, National above) from 30 December 2021, chosen by the filing date. Unfair-contract complaints go to the State Commission up to ₹10 crore and the National Commission above. A value within ten per cent of a limit, an unsure or unknown value, or a chosen commission that differs is flagged for legal-aid review. By place, for a District Commission: where you live or work for gain, where the cause of action arose, and where the opposite party is based; where there are several opposite parties and only some are based in a district, the Act needs the District Commission's permission, which is flagged.
- **Limitation.** Two calendar years from each possible cause-of-action date (29 February falls back to 28 February), counted to the filing date or today. When the dates disagree, it is labelled a legal question for legal aid; condonation for sufficient cause is mentioned without any promise.
- **Fee.** The band from the fee table in rule 7(2) of the commission rules (same amounts in the 2022 and 2023 substitutions, nil up to ₹5 lakh, up to ₹7,500 above ₹10 crore), with inclusive upper limits. Earlier filing dates are a gap.
- **Documents.** A numbered evidence index (E1, E2 ...), the missing invoice handled with a pointer to proof of payment, missing warranty (for goods), correspondence and relief evidence, and invoice totals compared with the value paid. Open filing objections stay as points to check.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Consumer Protection Act, 2019, sections 34, 47, 58 and 69, read section by section.
- Department of Consumer Affairs, Consumer Protection Acts (`https://consumeraffairs.gov.in/pages/consumer-protection-acts`): the Jurisdiction Rules, 2021 (G.S.R. 912(E), Gazette of 30 December 2021) and the fee table substitutions G.S.R. 892(E) (Gazette of 21 December 2022) and G.S.R. 606(E) (Gazette of 17 August 2023), read from the Gazette PDFs.
- e-Jagriti (`https://e-jagriti.gov.in/`): only the page title could be read (the page is an app shell); it is linked from the Department's site and the National Consumer Helpline.
- National Consumer Helpline (`https://consumerhelpline.gov.in/`), helpline 1915.
- National Consumer Disputes Redressal Commission (`https://ncdrc.nic.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: `https://edaakhil.nic.in/` and `https://confonet.nic.in/` did not respond from the checking server, so the commission directory and e-filing steps are not described.

## Limits
State and National Commission rules on place, State fee practice, e-filing steps and any change after the check date were not checked. The workspace does not file a case and does not decide whether a complaint is within time or will succeed. A qualified person has not reviewed it.
