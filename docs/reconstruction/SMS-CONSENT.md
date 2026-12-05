# SMS / Text-Message Consent Review

**Status:** Review and design only. **No SMS capability exists or was added.** This is an engineering compliance summary, **not legal advice**. Have counsel confirm before any SMS program launches, especially the items marked *verify*, because these rules have changed several times since 2023.

## 1. Current state (verified in code)

| Area | SMS? | Notes |
|---|---|---|
| Website forms (contact, booking, newsletter) | **No SMS consent collected** | Phone is optional on contact and booking. The only marketing opt-in is email (contact checkbox; newsletter sign-up) |
| Consent record sent to the CRM | Now explicit | `consent.marketingChannel: "email"`, `consent.sms: false`, `smsStatus: "not_collected"` |
| CRM Inquiries sheet | Now explicit | New column **SMS Consent**, always `No (not collected)` |
| Owner notification email | Now explicit | Phone line reads "(no SMS consent: call or email only)" |
| CRM outreach methods | No SMS | `Email, Instagram DM, Facebook DM, Phone Call, In-Person, Referral` |
| Outreach scripts (`outreach/`) | No SMS | Includes a cold **phone** script, see §4 |

**Rule enforced by design:** a phone number typed into a form is **not** permission to send marketing texts, and email marketing consent never extends to SMS.

## 2. Why SMS consent must be separate from email consent

| Requirement | Applies to | Summary |
|---|---|---|
| **TCPA** (47 U.S.C. § 227) and FCC rules | Calls **and texts** to mobile numbers | Marketing texts sent with automated technology need **prior express written consent**: a signed (e-signature/checkbox OK) agreement that clearly authorises *this sender* to send marketing texts to *that number*, and states that consent is not a condition of purchase. Statutory damages are per message. |
| FCC consent-revocation rules (2024 order) | All robocalls/robotexts | Consumers can revoke consent by **any reasonable means** (e.g. replying "STOP", "quit", "end"), and revocation must be honoured promptly (rule text: within 10 business days). *Verify* the current effective dates of each part; some were delayed. |
| FCC "one-to-one consent" rule (2023) | Lead-generation consent | Vacated by a federal court in January 2025, so not currently in force. *Verify.* Regardless, collect consent **only for Roman Creative Studio**, never shared or sold. |
| **Florida Telephone Solicitation Act** (Fla. Stat. § 501.059), as amended 2023 | Sales calls/texts to Florida numbers. Current prospects are in Highlands County, FL | Prior express written consent for automated sales calls/texts; calls/texts only between **8 a.m. and 8 p.m.** in the recipient's time zone (stricter than the federal 8 a.m.–9 p.m. window; *verify*); at most **3 calls/texts per 24 hours** on the same subject; Florida Do Not Call list. The 2023 amendment added a 15-day window to cure after a "STOP" reply before a text lawsuit can be filed. |
| **National Do Not Call Registry** (TSR/TCPA) | Telemarketing to residential and **mobile** numbers | Small-business owners often list their personal mobile as the business number; treat mobile numbers as residential unless confirmed otherwise. |
| **CTIA Messaging Principles + carrier A2P 10DLC registration** | Any business texting from a standard 10-digit number via a provider (Twilio, etc.) | The brand and the use case ("campaign") must be registered with carriers through the provider, or messages are filtered or blocked. Carriers review the opt-in flow and privacy policy: it must show program name, message types/frequency, "Msg & data rates may apply", HELP/STOP instructions, and a statement that **mobile numbers and SMS opt-in data are not shared with third parties for marketing**. |
| CAN-SPAM | Email only | Email consent and unsubscribe handling do **not** satisfy any SMS requirement. |

## 3. If SMS is wanted later (design, not implemented)

**Separate channels, separate consent.** Use a dedicated, **unchecked** checkbox, never bundled with email consent or a required field.

Draft disclosure, for counsel to review:

> ☐ Text me about my inquiry and occasional Roman Creative Studio offers at the number above. Message frequency varies (up to 4/month). Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our Privacy Policy and SMS Terms.

Consider two separate boxes if both are wanted: **transactional** (appointment confirmations/reminders for this request only) and **marketing**.

**Record per opt-in** (extend the existing consent block; the CRM column is already in place):
- `sms: true`
- the exact disclosure text and its version
- phone number in E.164 format
- timestamp, source page, submission ID
- channel scope (`transactional` | `marketing`)

**Opt-out:**
- The provider handles STOP/HELP keywords automatically.
- Opt-outs flow back into the CRM **Suppression List** (phone column), which import and sync already honour.
- Every number is checked against the suppression list before each send.

**Prerequisites before launch (owner decisions, some cost money, so none started):**
- Choose an SMS provider.
- Register for A2P 10DLC (one-time and monthly carrier fees apply).
- Add an SMS section to the privacy policy and publish SMS Terms.
- Scrub prospect numbers against the national and Florida DNC lists if any outbound marketing is planned.
- Counsel review.

**Never text prospects from the cold list (`outreach/prospects.csv`) for marketing.** None of them have given written consent.

## 4. Related phone-call risk (current practice)

`outreach/phone-script.md` supports **manual cold calls** to local businesses. Manual, live, one-to-one calls are lower risk than automated texting, but these still apply:
- **Calling hours:** 8 a.m.–8 p.m. recipient local time for Florida numbers (*verify*), and no more than 3 calls in 24 hours on the same subject.
- **Do Not Call lists:** national and Florida, for numbers that are personal mobiles.
- **Honour "don't call me again" immediately:** set the prospect to **Do Not Contact**. The new Suppression List then stops that number being re-imported.

Recommendation: add these three rules to `OUTREACH_PLAYBOOK.md` once counsel confirms the windows (a doc change, not made yet).
