# Safety and support notice

GlowMinds is a wellness/support chatbot, not professional or emergency care.
Messages may be sent to Google Dialogflow and, when selected by the routing
policy, Google Gemini. Avoid sharing information that you would not want
processed by those providers.

## Crisis keyword heuristic

Before any NLU provider is called, the service normalizes the message and scores
matches against `CRISIS_KEYWORDS`. At or above `CRISIS_THRESHOLD`, it returns a
pre-written support response, does not call Dialogflow or Gemini, stores only a
redacted placeholder for the user message, and logs a flag without message text.
The list and threshold are configurable through validated environment values.

This is a simple phrase-matching heuristic. It can miss indirect, misspelled,
multilingual, or context-dependent risk, and can flag benign phrases. It does
not assess urgency, diagnose, or guarantee safety. A match is not proof of
imminent danger.

## Support information

- **India:** Tele-MANAS is available at **14416** or **1800-891-4416**. The
  Ministry of Health and Family Welfare describes the service as free,
  confidential, and available 24/7: [Press Information Bureau release](https://pib.gov.in/PressReleseDetailm.aspx?PRID=2321522&lang=1&reg=1).
- **Other locations:** [Find A Helpline](https://findahelpline.com) lists
  country-specific support services.
- If someone is in immediate danger, contact local emergency services or go to
  the nearest emergency department. If possible, reach out to a trusted person
  who can stay with them.

The response text is maintained in `server/src/modules/safety/helplines.ts`.
Review numbers, availability, and links before a public launch.
