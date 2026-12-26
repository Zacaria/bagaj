# Bagaj privacy policy

Last updated: 26 December 2026

Bagaj is published by HaveSomeCode. It stores the skills your AI agent uses, such as a "my voice" skill that describes how you write, and serves them back to your agent through MCP. This page explains what we keep, where it goes, how long we keep it and how to have it removed.

## What we store

- **Your account details:** the email address and the name you gave when you signed up. We use them to sign you in and to contact you about your account. We need both to create an account.
- **Google sign-in.** If you choose "Continue with Google", Google sends us your name, your email address and your profile picture. We store them in your account.
- **Your skills.** Each skill is a Markdown file, with its version history.
- **The state of a skill**, for the skills that keep one. It is a short text that says where things stand, for example what is planned and what you decided. Your AI agent updates it as you work together, and you can read, edit or clear it on the skill's page. We keep the current text and the one before it, so that you can go back.
- **The image of a skill**, if you add one. Your browser crops it to a small square and encodes it again before sending it, which removes the details a photo carries, such as where it was taken. We receive only that small image, never the original file. Only you can see it, when signed in to Bagaj, and it is not sent to your AI.
- **Your settings**, for example whether skill updates apply automatically and whether verbatim excerpts are allowed. We also keep how often your AI offers to clean up your skills, the date of its last offer and the date of your last clean-up.
- **Sign-in sessions.** For each session we record the IP address and the browser user agent it was opened from. We use them to keep you signed in and to protect your account.
- **Connected AI apps.** For each app you connect to Bagaj (Claude, ChatGPT or another), we keep the app name, the date it was connected and the date it was last used. We also keep the access tokens that let the app reach your skills, stored in hashed form.
- **Your Plus subscription.** If you subscribe, we keep your Stripe customer and subscription identifiers, the status of the subscription, the date it started and the date your paid period ends. You enter your card details on Stripe's payment page, and they never reach us.
- **Request logs.** Cloudflare, which hosts Bagaj, logs the requests made to the service (see "Who receives your data").

Bagaj sets one kind of cookie: the one that keeps you signed in. The service needs it to work, so there is no cookie banner. Bagaj has no advertising.

## How we measure use

- **Visits to bagaj.io** are counted with Cloudflare Web Analytics. It sets no cookie, stores nothing on your device and does not follow you across sites.
- **Use of the service.** We record a few events to know whether Bagaj helps: an account was created (with Google or with email), an AI app was connected (Claude, ChatGPT, Codex, Copilot, Gemini or another), a Bagaj tool was called (its name and whether it worked), a skill was created or updated. Each event carries a code derived from your account, not your email or your name. It never contains the text of your skills, their state or what you ask your agent.
- **Failures on bagaj.io.** When something breaks on a page (an error, a failed sign-in or connection, a page that does not exist), your browser tells us what kind of failure it was and on which type of page. The report sets no cookie and contains no email, name, skill name or skill text, and nothing that identifies you or your account.

We do not store the texts you paste into your chat or the drafts your agent writes. Those stay in your conversation with your AI provider. A skill or its state only reaches Bagaj when your agent saves it.

## How it is protected

Everything travels over HTTPS and is encrypted at rest. Bagaj is not zero-knowledge: our service can read your skills, their state and their image in order to serve them to you. Because they can contain details about you, avoid putting in them anything you would not want stored on a hosted service.

## What we do with your data

- We use it to run Bagaj and nothing else.
- We never train models on your data.
- We do not sell it.

## Legal basis

- **To run your account and your skills** (account details, Google sign-in details, skills, their state and their image, settings, connected apps, Plus subscription). This is needed to provide the service you signed up for. The legal basis is the contract between you and us.
- **To keep the service secure** (the IP address and user agent of your sessions, and request logs). We have a legitimate interest in protecting accounts and finding faults. You can object to this (see "Your rights").
- **To measure use** (visit counts, the usage events and the failure reports above). We have a legitimate interest in knowing whether Bagaj is useful and what to improve. You can object to this (see "Your rights").

## Your AI provider

When your agent loads a skill, the skill and its state are sent to the AI provider you connected (Claude, ChatGPT, Gemini or another). From that point the provider's own terms and privacy policy apply. We do not control what the provider does with them.

## Who receives your data

- **Cloudflare** hosts Bagaj and processes the requests made to it, including the request logs it keeps, the visit counts, the usage events and the failure reports.
- **Google**, if you use "Continue with Google". Google tells us your name, email address and profile picture, and learns that you sign in to Bagaj. Google's privacy policy applies to what it does with that.
- **Stripe Payments Europe, Limited** (Ireland), if you subscribe to Plus. We send it your email address. It collects your card details and billing information, processes the payment and tells us whether it went through. For the payment data it keeps for its own purposes, such as fraud prevention and accounting, Stripe's own privacy policy applies (stripe.com/privacy).
- **The AI provider you connect** receives the skills your agent loads, with their state.

Nobody else receives it.

## Outside the European Union

Cloudflare, Inc., Google LLC and Stripe, LLC (the American parent company of Stripe) are American companies. They are on the EU-U.S. Data Privacy Framework list (Cloudflare and Google checked on 2 December 2026 at dataprivacyframework.gov; Stripe's certification read the same day on stripe.com/legal/data-privacy-framework), which the European Commission recognises as giving data an adequate level of protection.

The AI providers are also American. When your agent loads a skill, the skill and its state go to the provider you chose, at your request, under that provider's own terms.

## How long we keep it

- Your account, skills, version history and settings are kept until you delete them or ask us to delete your account.
- The state of a skill is kept until you delete the skill. When it is changed or cleared, the text it replaced is kept until the next change, then erased.
- The image of a skill is kept until you replace it, remove it or delete the skill.
- Sign-in sessions expire 7 days after you last used them. An expired session no longer signs you in.
- Connected-app access tokens last 1 hour. Refresh tokens last 60 days. After that the app has to be connected again.
- Request logs are kept by Cloudflare for at most 7 days.
- Usage events are kept by Cloudflare for 3 months.
- Your Plus subscription identifiers are kept with your account. Stripe keeps payment records for the period the law requires.
- The law may require us to keep some identification data longer (see "Deleting your data").

## Your rights

Under the GDPR you can:

- ask for a copy of the data we hold about you (access);
- have inaccurate data corrected (correction);
- have your data deleted (deletion);
- ask us to limit how we use your data while a request is examined (restriction);
- receive your skills, their state, their image and your settings in a portable format (portability);
- object to how we use your data (objection).

You can also tell us what should happen to your data after your death.

To use any of these, write to z@havesomecode.io from the address you signed up with. We answer within one month.

If you think we handled your data badly, you can complain to the CNIL, the French data protection authority (cnil.fr).

## Deleting your data

You can ask us to delete your account at any time. We delete your account email and name, skills, their state, image and version history, settings and sign-in sessions. See the [support page](support.md) for how.

We may keep the identification data that French law requires hosting providers to keep, for the period the law sets.

## Who is responsible

Bagaj is published by HaveSomeCode, which is responsible for the data described on this page. Contact: z@havesomecode.io.

## Changes

If this policy changes, we update the date above.

## Contact

z@havesomecode.io
