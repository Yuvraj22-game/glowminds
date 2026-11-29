# Dialogflow ES agent

The Dialogflow ES agent is external to this repository. No agent export or
intents ZIP was present in the tracked repository/history scan, so this page is
a high-level category guide, not a verified list of trained intent names or
training phrases.

The current project description says the agent contains roughly 110 wellness
intents plus Small Talk. That count and the live agent contents must be checked
in the Dialogflow console before presenting them as verified.

Expected categories to review in the live agent:

- Greetings, help, and conversation openers.
- Mood check-ins and emotional vocabulary.
- Everyday stress, coping, grounding, and mindfulness.
- Sleep, routines, motivation, and habit support.
- Gratitude, reflection, and positive self-talk.
- Small Talk and a clear default fallback.

For each intent, verify its display name, training examples, response
fulfillment, confidence behavior, and whether it is safe for a general
wellness-support demo. Do not add real user conversations as training data
without separate consent and review.

## Export handling

Keep agent exports in an approved private location unless a sanitized,
non-sensitive export is intentionally added to `docs/agent/`. Before committing
an archive, inspect it for project identifiers, training examples, service
account files, and user data. No archive is currently included.
