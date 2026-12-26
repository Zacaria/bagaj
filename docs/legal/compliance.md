# Bagaj compliance inventory (GDPR and other rules)

Research date: 2 December 2026. Sources were fetched that day; each point links the official text. EU law links go to the Publications Office of the EU, which publishes EUR-Lex.

**This is research, not legal advice.** Nobody with a legal qualification has signed this off. Section 10 lists the three questions worth paying a lawyer for.

How to read it:

- **Verified** means the rule text was read at the linked source, or the fact was read in the code or on the live site.
- **Inference** means the conclusion is my reading of how the rule applies to Bagaj. A lawyer could disagree.
- Owners: **copywriter** for page text, **builder** for code, **Zacaria** for facts or decisions only he holds.

## 1. Gaps, ranked

### Blocks launch

"Launch" here means inviting the first real users (stage 1: 10 people by 31 Jan 2027) and submitting to the Claude and ChatGPT directories.

| # | Gap | Fix | Owner | Detail |
|---|---|---|---|---|
| L1 | **Done 2 Dec 2026:** `/legal-notice` (`docs/legal/legal-notice.md`) names the publisher, director and host. Share capital and VAT number still to add. Was: bagaj.io has no legal notice (mentions légales). | Publish a legal notice page with the publisher's legal identity, address, phone, registration number, publication director and the host's details. Link it in the footer. | Zacaria gives the identity, copywriter writes, builder publishes | §3 |
| L2 | The privacy policy lacks items GDPR Art. 13 requires: legal basis, transfers outside the EU, the controller's legal identity, exact retention periods, two rights. | Add the missing paragraphs listed in §2.2. | copywriter | §2.2 |
| L3 | The privacy policy says "Nobody else receives it", but Google sign-in is live and is not mentioned anywhere. | Add Google sign-in to "What we store" and "Who receives your data". | copywriter | §2.4 |
| L4 | The sign-up form shows no sentence about the terms or the privacy policy. The terms say "By creating an account … you accept them", but the user is never told so at that moment. | Add one line under the "Create account" and "Continue with Google" buttons, linking both pages. | builder | §2.2, §5 |
| L5 | The privacy policy promises full deletion on request. French law probably requires a host to keep identification data for 1 to 5 years. | Add one sentence reserving data the law requires us to keep. Ask a lawyer whether the retention duty applies (question 1 in §10). | copywriter, then lawyer | §3.3 |

The record of processing (GDPR Art. 30) and a breach procedure (Art. 33) were also missing. Drafts are in Annex A and Annex B, so they no longer block: Zacaria only has to keep them up to date.

### Before Plus is sold (€4/month, IDEA.md decision 13)

Decision 13 was recorded on 2 December while this research ran. A paid consumer plan brings rules the free plan avoids.

| # | Gap | Fix | Owner | Detail |
|---|---|---|---|---|
| P1 | **Decided 3 Dec 2026:** Zacaria joins a mediator (CM2C recommended) after 10 Plus sales; until then the terms only say to write to z@havesomecode.io first. Gap: every professional must give consumers access to one and publish its contact details. | Zacaria joins a consumer mediation body; copywriter adds its name and address to the terms. | Zacaria, copywriter | §5.3 |
| P2 | **Written 2 Dec 2026:** model withdrawal form, seller address and phone are in the terms. The mediator line waits for P1. Was: pre-contract information incomplete. | Covered by L1 and P1, plus the model withdrawal form in the terms. | copywriter | §5.3 |
| P3 | **Rewritten 2 Dec 2026** (30 days' email notice for changes; liability clause no longer excludes our liability). Was: three terms clauses are at risk in a consumer contract: liability exclusion, silent acceptance of changes, free change of limits. | Rewrite them as proposed in §5.2. | copywriter | §5.2 |
| P4 | **Written 2 Dec 2026** in `docs/legal/fr/` and `docs/landing/pricing-fr.md`; the builder wires the pricing text. Was: the offer and terms exist only in English. French law requires French for the offer and terms of a service sold in France. | Publish French versions of the pricing section, terms and privacy policy. | copywriter | §5.4 |
| P5 | ChatGPT forbids plugins from showing subscription plans or promoting upgrades. | The limit message returned through MCP may say a limit is reached. It must not advertise Plus or link to checkout. | builder | §8.2 |
| P6 | **Written 2 Dec 2026:** Stripe is in the privacy policy and Annex A. Was: the payment provider becomes a new recipient of personal data. | Add it to the privacy policy and to Annex A when it is chosen. | copywriter | §2.4 |

### Before business clients

| # | Gap | Fix | Owner | Detail |
|---|---|---|---|---|
| B1 | No data processing agreement to offer. For a business client Bagaj is a processor, and GDPR Art. 28 requires a contract. | Write a DPA template: subject, duration, data types, sub-processor list (Cloudflare), security, breach notice, deletion at end. | copywriter drafts, lawyer reviews | §2.5 |
| B2 | The database location is not pinned to the EU. Cloudflare only allows this choice when the database is created. | Check where the D1 database runs. If it has no `eu` jurisdiction, create a new one with `--jurisdiction=eu` and migrate while the data is small. | builder | §2.6 |
| B3 | Unclear whether the French host retention duty applies and what it requires per saved skill. | Lawyer question 1 in §10. | lawyer | §3.3 |
| B4 | The EU Data Act may add contract clauses on switching and export for cloud services. | Lawyer question 3 in §10. The SKILL.md open format already covers the technical side. | lawyer | §9 |

### Later

| # | Gap | Fix | Owner | Detail |
|---|---|---|---|---|
| X1 | Account deletion and full export work only by email. | Add "Delete my account" and "Export all my skills" in Settings. | builder | §2.8 |
| X2 | Expired sessions keep the IP address and user agent with no purge. | Delete expired `session`, `oauth_codes` and `oauth_tokens` rows on a schedule. | builder | §2.7 |
| X3 | The terms set no minimum age. | Add "You must be at least 15 years old". | copywriter | §2.9 |
| X4 | Email addresses are not verified and there is no password reset. | Add email verification and reset when an email sender is chosen. | builder | §2.10 |
| X5 | Google sign-in tokens may be stored although Bagaj never uses them after sign-in. | Check the `account` table; stop storing them if Better Auth allows it. | builder | §2.10 |

### Nothing to do

- **Cookie banner:** not needed (§4).
- **Data protection officer:** not required (§2.11).
- **Impact assessment (DPIA):** not required at this scale (§2.11).
- **EU AI Act:** no obligation falls on Bagaj today (§6).
- **DSA transparency report and platform duties:** Bagaj is exempt or out of scope (§7).
- **Cloudflare processor contract:** already in place through Cloudflare's standard terms (§2.5).

## 2. GDPR

Source for all article numbers below: Regulation (EU) 2016/679, <http://publications.europa.eu/resource/celex/32016R0679>.

### 2.1 Does the GDPR apply, and in which role?

**Verified.** Users who keep a "my voice" skill for themselves act in a "purely personal or household activity" (Art. 2(2)(c)). That does not exempt Bagaj. Recital 18: "this Regulation applies to controllers or processors which provide the means for processing personal data for such personal or household activities."

**Inference.**

- Personal and Plus plans: HaveSomeCode is the **controller**. It decides why and how account data, sessions and skills are stored.
- Business plan: the client decides what goes into its skills and why. HaveSomeCode is then a **processor** (Art. 4(8): one "which processes personal data on behalf of the controller"). See §2.5.

A skill can contain personal data about other people (a client's name in a quoted email). Bagaj already limits this: the MCP instructions tell the agent to "never include personal data (names, addresses, numbers, client details)" in excerpts, and excerpts are off by default (`worker/instructions.ts`, `settings.excerpts`). This is a real data-minimisation measure (Art. 25) and worth keeping.

### 2.2 Information given to users (Art. 13)

**Rule, verified.** At the time data is collected, the controller provides: "the identity and the contact details of the controller", "the purposes of the processing … as well as the legal basis", the legitimate interests when that basis is used, "the recipients or categories of recipients", any transfer to a third country with "the existence or absence of an adequacy decision", "the period for which the personal data will be stored", the rights including "restriction of processing", and "the right to lodge a complaint with a supervisory authority" (Art. 13(1) and (2)).

French law adds one item (verified): the person is informed "du droit de définir des directives relatives au sort de ses données à caractère personnel après sa mort" (Loi n° 78-17, art. 48, <https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000043887431>).

**What the privacy page already does.** Lists the data stored, the purposes, Cloudflare and the AI provider as recipients, the rights of access, correction, deletion, portability and objection, the CNIL complaint, a contact address and a one-month reply time. It states plainly that Bagaj is not zero-knowledge.

**What is missing.**

| Item | Proposed content | Why |
|---|---|---|
| Controller identity | The legal name behind "HaveSomeCode" and a postal address | Art. 13(1)(a). A trade name is not an identity. Same facts as L1. |
| Legal basis | Account, skills, settings, connected apps: performance of the contract with the user (Art. 6(1)(b)). Session IP address, user agent and request logs: legitimate interest in securing the service (Art. 6(1)(f)). | Art. 13(1)(c) and (d). CNIL lists the six bases: <https://www.cnil.fr/fr/les-bases-legales/liceite-essentiel-sur-les-bases-legales> |
| Transfers outside the EU | Cloudflare, Inc. is a US company; the AI providers are US companies. State the safeguard (§2.6). | Art. 13(1)(f) |
| Retention | Sessions: 7 days after last use. Request logs: 3 days. | Art. 13(2)(a). See §2.7 for where these numbers come from. |
| Restriction right | Add "ask us to limit how we use your data while a request is examined". | Art. 13(2)(b), Art. 18 |
| After-death instructions | One sentence. | Loi 78-17 art. 48 |
| Whether data is required | "We need your email and a name to create the account." | Art. 13(2)(e) |
| Sign-in cookie | One sentence (§4). | Good practice, not an obligation |

**L4, sign-up form (verified in code).** `web/src/App.tsx` shows the links Privacy, Terms and Support only in the page footer. The sign-up card (`AuthCard`, about lines 141–245) has no sentence about them. Proposed line under the buttons: "By creating an account you accept the Terms. The Privacy policy explains how we handle your data." Do not use a pre-ticked box, and do not ask for consent to the privacy policy: the legal basis is the contract, not consent.

### 2.3 Legal basis (Art. 6)

**Verified.** Art. 6(1)(b): "processing is necessary for the performance of a contract to which the data subject is party". Art. 6(1)(f): "necessary for the purposes of the legitimate interests pursued by the controller".

**Inference.** Consent is not needed anywhere today: no marketing emails, no advertising, and the usage measurement added on 2 December 2026 is cookieless and pseudonymous (§4.1), on legitimate interest with a right to object. If a newsletter or product emails are added later, they need their own basis.

Special categories (Art. 9: health, political opinions, religion and others): Bagaj does not ask for them, and the privacy page already tells users to "avoid putting in it anything you would not want stored on a hosted service". A user may still paste such text. Keep the warning.

### 2.4 Recipients

| Recipient | Role | In the privacy page? |
|---|---|---|
| Cloudflare (Workers, D1, logs) | Processor | Yes |
| AI provider the user connects (Anthropic, OpenAI, Google) | Receives the skills the user's agent loads, at the user's request | Yes |
| Google sign-in | Identity provider. Google sends name, email and profile picture, and learns that the user signs in to Bagaj | **No (L3)** |
| "Sign in with ChatGPT" (access requested from OpenAI on 2 Dec) | Same as Google once live | Add when it ships |
| Stripe Payments Europe, Limited (Ireland) | Payment provider for Plus. Receives the user's email; collects card and billing data on its own page | Yes (written 2 Dec 2026, P6; goes live with the payment) |

**Verified in code.** `worker/index.ts` enables Google with account linking; `https://bagaj.io/api/auth-providers` returns `{"google":true}`; the `user` table has an `image` column and the `account` table has `accessToken`, `refreshToken` and `idToken` columns.

Google's own rules ask for the same disclosure: "You must disclose all user data that you access, use, store, delete, or share" (Google API Services User Data Policy, <https://developers.google.com/terms/api-services-user-data-policy>).

### 2.5 Processors and contracts (Art. 28)

**Rule, verified.** "Processing by a processor shall be governed by a contract or other legal act … that sets out the subject-matter and duration of the processing, the nature and purpose of the processing, the type of personal data and categories of data subjects" (Art. 28(3)).

**Cloudflare: already covered. Verified.** The Cloudflare Self-Serve Subscription Agreement says Cloudflare "will handle such Personal Data in compliance with Cloudflare's Data Processing Addendum … which is hereby incorporated by reference into this Agreement" (<https://www.cloudflare.com/terms/>, last updated 12 September 2025; DPA at <https://www.cloudflare.com/cloudflare-customer-dpa/>). Nothing to sign. Keep a dated copy of both documents with the record of processing.

**Google and the AI providers are not processors of Bagaj. Inference.** They act for their own purposes under their own terms with the user. No Art. 28 contract is needed with them.

**Business clients (B1).** When a company puts its staff's or clients' data into Bagaj, the company is the controller and must have an Art. 28 contract with HaveSomeCode. CNIL guidance: <https://www.cnil.fr/fr/travailler-avec-un-sous-traitant>. The DPA must also carry the processor's duties: notify the client of a breach "without undue delay" (Art. 33(2)), get authorisation for sub-processors (Art. 28(2)), and keep a processor record (Art. 30(2)).

### 2.6 Transfers outside the EU (Art. 44–46)

**Verified.**

- Art. 45(1): a transfer "may take place where the Commission has decided that the third country … ensures an adequate level of protection".
- Commission Implementing Decision (EU) 2023/1795, Art. 1: "the United States ensures an adequate level of protection for personal data transferred from the Union to organisations in the United States that are included in the 'Data Privacy Framework List'" (<http://publications.europa.eu/resource/celex/32023D1795>).
- Cloudflare's DPA defines and relies on the Data Privacy Framework and on the EU standard contractual clauses of Decision 2021/914.
- The decision is under challenge. The Court of Justice lists case C-703/25 P, Latombe v Commission, an appeal lodged on 31 October 2025 against General Court judgment T-553/23 of 3 September 2025, as **pending** (<https://infocuria.curia.europa.eu/tabs/affair?lang=EN&searchTerm=%22C-703/25%22&publishedId=C-703/25+P>). The decision stays valid until a court says otherwise.

**Not verified.** Whether Cloudflare, Inc., Anthropic, OpenAI and Google LLC are each on the Data Privacy Framework list today. Smallest check: search each name at <https://www.dataprivacyframework.gov/list> before the copywriter names the safeguard.

**Where the data sits. Verified.** Cloudflare D1: "By default, D1 will automatically create your primary database instance in a location close to where you issued the request to create a database." A jurisdiction (`eu`) restricts where the database runs and stores data, but "Jurisdictions can only be set on database creation and cannot be added or updated after the database exists" (<https://developers.cloudflare.com/d1/configuration/data-location/>). `wrangler.jsonc` sets no jurisdiction, and I did not query the live database. **B2** asks the builder to check. Moving a small database now costs far less than moving it after business clients sign.

**The AI provider. Inference.** The user connects their own AI account and their agent fetches the skill. A lawyer may see this as the user's own disclosure, not a transfer by Bagaj. Stating it in the privacy page costs one sentence and covers both readings.

### 2.7 Retention (Art. 5(1)(e))

**Rule, verified.** Data is "kept in a form which permits identification of data subjects for no longer than is necessary". CNIL guidance: <https://www.cnil.fr/fr/les-durees-de-conservation-des-donnees>.

| Data | Actual retention | Evidence | Stated in the privacy page? |
|---|---|---|---|
| Account, skills, versions, settings, skill state (current text and the one before) | Until deletion | Schema, `ON DELETE CASCADE` on every user table | Yes |
| Sign-in session (with IP and user agent) | Expires 7 days after last use | No session setting in `worker/index.ts`; Better Auth default: "The session expires after 7 days by default" and is extended when used (<https://www.better-auth.com/docs/concepts/session-management>) | Says only "sessions expire" |
| Access tokens / refresh tokens | 1 hour / 60 days | `worker/oauth.ts` lines 276–290 | Yes |
| Request logs (Cloudflare Workers Logs) | 3 days on Workers Free, 7 days on Workers Paid. The page announces a pricing change from 1 December 2026; recheck the retention figure before printing it. | <https://developers.cloudflare.com/workers/observability/logs/workers-logs/>; `observability.enabled: true` in `wrangler.jsonc` | Says "kept by Cloudflare under its own retention rules" |

**X2.** No scheduled job deletes expired rows (no cron trigger in `wrangler.jsonc`, no purge query in `worker/`). Expired sessions keep their IP address and user agent until the account is deleted.

### 2.8 Rights of the person (Art. 12, 15–21)

**Rule, verified.** Reply "without undue delay and in any event within one month of receipt of the request" (Art. 12(3)). Portability covers data the person "has provided to a controller, in a structured, commonly used and machine-readable format" when the basis is a contract (Art. 20(1)).

**Already done.** The privacy page promises one month. A skill is a Markdown file in an open format, so portability is easy. The user can delete a skill and disconnect an app in the interface (`DELETE /api/skills/:name`, `DELETE /api/connections/:clientId`).

**Missing (X1).** `worker/api.ts` has no route to delete the account or export everything. Both go through an email to z@havesomecode.io. That is lawful and fine for 10 users. It becomes manual work as the user count grows.

### 2.9 Children

**Verified.** Art. 8 sets an age threshold only where the basis is consent. Bagaj relies on the contract, so Art. 8 does not apply directly. OpenAI requires that plugins "may not explicitly target children under 13" (§8.2).

**Inference.** A minor's capacity to accept terms is a contract-law matter. A minimum age of 15 is a simple line to add (X3). I took 15 from the French digital-consent age in Loi 78-17 art. 45, which I did not re-read today.

### 2.10 Security (Art. 32)

**Already done, verified.**

- HTTPS only; secure cookies on https (`worker/index.ts`).
- Encryption at rest: "All objects stored in D1, including metadata, live databases, and inactive databases are encrypted at rest", with AES-256 and keys managed by Cloudflare (<https://developers.cloudflare.com/d1/reference/data-security/>). The claim "encrypted at rest" on the privacy page and in `plugin/plugin.json` is accurate. It is Cloudflare's disk-level encryption: Bagaj itself can read the skills, which the privacy page already says.
- OAuth tokens and authorisation codes are stored hashed (`oauth_tokens.accessTokenHash`, `refreshTokenHash`, `oauth_codes.codeHash`).
- Refresh tokens rotate on use; PKCE is required.

**Weak points.**

- `requireEmailVerification: false`: anyone can open an account with an address they do not own, and there is no password reset. The existing hook that removes the password credential when Google proves the address limits the damage (X4).
- The `account` table can hold Google access, refresh and ID tokens that Bagaj never uses after sign-in. I did not look at the live database (X5).

### 2.11 Record, breach, DPO, impact assessment

**Record of processing (Art. 30). Verified.** The exemption for organisations under 250 people does not apply when "the processing is not occasional" (Art. 30(5)). CNIL confirms small companies must record "les traitements non occasionnels (exemple : … gestion des clients/prospects …)" (<https://www.cnil.fr/fr/RGPD-le-registre-des-activites-de-traitement>). Hosting user accounts is not occasional, so Bagaj needs a record. **Annex A is a draft.**

**Breach (Art. 33–34). Verified.** Notify the authority "without undue delay and, where feasible, not later than 72 hours after having become aware of it … unless the personal data breach is unlikely to result in a risk". Tell the people concerned when the risk is high (Art. 34(1)). "The controller shall document any personal data breaches" (Art. 33(5)). CNIL: <https://www.cnil.fr/fr/violations-de-donnees-personnelles-les-regles-suivre>. **Annex B is a draft procedure.**

**DPO (Art. 37). Verified rule, inferred conclusion.** A DPO is mandatory for a public body, for "regular and systematic monitoring of data subjects on a large scale", or for large-scale processing of special categories. None fits Bagaj. No DPO is required. Do not use the title "DPO" for the contact address, because the title carries duties.

**Impact assessment (Art. 35). Inference.** Required when processing "is likely to result in a high risk". Storing writing-style notes for a few users, with no profiling, no monitoring and no sensitive data by design, does not meet that bar. Review this if Bagaj stores business clients' customer data at scale.

## 3. French LCEN: legal notice and host duties

Source: Loi n° 2004-575 du 21 juin 2004, <https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000801164>.

### 3.1 What the legal notice must contain (L1)

**Verified, art. 1-1 I.** Publishers of an online service "mettent à la disposition du public, dans un standard ouvert" :

1. for a natural person: "leurs nom, prénoms, domicile et numéro de téléphone" and the registration number if registered;
2. for a company: "leur dénomination ou leur raison sociale et leur siège social, leur numéro de téléphone" and "le numéro de leur inscription, leur capital social et l'adresse de leur siège social";
3. "Le nom du directeur ou du codirecteur de la publication";
4. "Le nom, la dénomination ou la raison sociale, l'adresse et le numéro de téléphone du fournisseur de services d'hébergement".

**Verified, art. 19.** Anyone doing e-commerce, which includes services "lorsqu'ils ne sont pas rémunérés par ceux qui les reçoivent" (art. 14), gives "un accès facile, direct et permanent utilisant un standard ouvert" to: name or company name, address, email address, "des coordonnées téléphoniques permettant d'entrer effectivement en contact avec elle", registration number, share capital, and VAT number if it has one.

**Penalty, verified.** Not respecting art. 1-1 I and II "Est puni d'un an d'emprisonnement et de 75 000 euros d'amende". The government's business site states for the commercial information duty: "puni de 375 000 € d'amende pour une société et de 75 000 € d'amende pour une entreprise individuelle" (<https://entreprendre.service-public.gouv.fr/vosdroits/F37351>, checked 13 October 2026 by the site).

The exception that lets a publisher hide behind its host applies only to "Les personnes éditant à titre non professionnel". Bagaj sells a Plus plan and business agreements, so it does not apply.

### 3.2 Bagaj today

**Verified on the live site, 2 December 2026.** `https://bagaj.io/mentions-legales` and `/legal` return the app shell, not a page. The privacy, terms and support pages name only "HaveSomeCode" and an email address. No postal address, phone number, registration number, publication director or host details appear anywhere. `https://www.havesomecode.io/confidentialite` names "Zacaria Chtatar · HaveSomeCode" as controller, also without a registration number or address.

**Missing facts, held only by Zacaria:** legal form (sole trader or company), SIREN, registered address, a phone number, VAT number if any. For a sole trader the name is followed by "entrepreneur individuel" or "EI", and the address is the business domiciliation address (service-public page above).

The same page can carry the DSA contact points (§7).

### 3.3 Host retention duty (L5, B3)

**Verified, art. 6 V A.** Hosts "détiennent et conservent les données de nature à permettre l'identification de quiconque a contribué à la création du contenu ou de l'un des contenus des services dont elles sont prestataires". Breach "est puni d'un an d'emprisonnement et de 250 000 euros d'amende" (art. 6 V B).

**Verified, Décret n° 2021-1362** (<https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000044228912>):

- identity data, kept "jusqu'à l'expiration d'un délai de cinq ans à compter de la fin de validité du contrat": name, postal addresses, "adresses de courrier électronique", phone numbers;
- other account-creation data, kept one year after the account closes: "L'identifiant utilisé", pseudonyms, password-verification data;
- technical data for each content creation, kept one year: connection identifier, protocols and related items.

The decree lists what to keep when the host holds it. Bagaj holds name and email, not postal address or phone.

**Inference.** Bagaj stores content at the user's request, so it fits the hosting definition the LCEN now takes from the DSA. The duty was written for content that reaches the public, and Bagaj's skills are private to their owner. Whether it applies in full is a lawyer's call (question 1 in §10).

**The conflict today.** The privacy and support pages say: "We delete your account email and name, skills, version history, settings and sign-in sessions." If the duty applies, name and email must be kept five years after the account ends. The cheap, safe step now is one sentence: "We may keep the identification data French law requires hosting providers to keep (LCEN art. 6, décret 2021-1362), for the period it sets." GDPR allows this: the erasure right does not apply where processing is necessary "for compliance with a legal obligation" (Art. 17(3)(b)).

## 4. ePrivacy and cookies

**Rule, verified.** Storing or reading information on a user's device needs consent, except when it is "strictly necessary in order for the provider of an information society service explicitly requested by the subscriber or user to provide the service" (Directive 2002/58/EC, Art. 5(3), consolidated: <http://publications.europa.eu/resource/celex/02002L0058-20091219>). French transposition: Loi 78-17 art. 82, same exemption (<https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000037813978>). CNIL: <https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/que-dit-la-loi>.

**Bagaj today, verified.**

- A visitor gets no cookie: `https://bagaj.io/` and `https://bagaj.io/api/auth/get-session` answer without a `Set-Cookie` header. The cookies come from Better Auth at sign-in (the session cookie, and short-lived ones during the Google redirect). I did not sign in to list them by name.
- No advertising and no external fonts. The only third-party script is Cloudflare's Web Analytics beacon, added on 2 December 2026 (§4.1); before that the live page loaded only `/assets/*` from bagaj.io.

**Conclusion (inference).** A sign-in cookie is strictly necessary for a service the user asked for. No consent and no banner. One sentence in the privacy page is good practice.

### 4.1 Usage measurement (added 2 December 2026)

**Verified in code.**

- **Web Analytics.** Every page loads Cloudflare's beacon (`static.cloudflareinsights.com/beacon.min.js`, `index.html` and the legal pages). Cloudflare documents it as cookieless: it sets no cookie and uses no local storage, and it counts visits and page views without a visitor identifier.
- **Product events** (`worker/analytics.ts`) are written by the Worker to Workers Analytics Engine, dataset `bagaj_events`: sign-up (google/email), AI app connected (tool family from the OAuth client name), MCP tool call (tool name, ok/error), skill created, skill updated (web or MCP). The only user key is an HMAC of the user id with `AUTH_SECRET`, truncated to 24 hex characters. No email, name, skill text, prompt or tool argument is written (`tests/analytics.test.ts` asserts it). Analytics Engine keeps rows 3 months. The Worker also keeps one D1 row per account and UTC day in `mcp_usage_days` (the same HMAC key, the day, the number of MCP tool calls) so daily active accounts survive the 3 months; no tool name or argument is stored there.

- **Failure reports (added 26 December 2026).** The app page (not the legal pages) loads `https://frictions.havesomecode.io/f.js`, a HaveSomeCode Worker on Cloudflare. When something fails it sends the page template (`/skills/:id`), a failure type and a fixed label or a script position, without cookies, storage or visitor identifier. The IP address is a rate-limit key for one minute and is not recorded.

**Inference.** Nothing is stored on or read from the user's device for measurement beyond loading a script, so Art. 5(3) ePrivacy does not call for consent and there is still no banner. The events are pseudonymous personal data under GDPR (we hold the key): legitimate interest (Art. 6(1)(f)), disclosed in the privacy page with the 3-month retention and the right to object. Adding a cookie, a cross-site identifier or a third-party analytics vendor reopens this point.

## 5. Consumer law

### 5.1 Free Personal plan

**Verified.** The EU rules on digital-service conformity and on distance contracts also apply when "the consumer provides or undertakes to provide personal data to the trader, except where the personal data provided by the consumer are exclusively processed by the trader for the purpose of supplying the digital content or digital service" (Directive (EU) 2019/770, Art. 3(1), <http://publications.europa.eu/resource/celex/32019L0770>; same wording in Directive 2011/83/EU, Art. 3(1a), <http://publications.europa.eu/resource/celex/02011L0083-20220528>).

**Inference.** Bagaj uses personal data only to run the service: no training, no sale, no advertising. The free plan therefore falls in the exception: no legal conformity guarantee and no 14-day withdrawal procedure for the free plan. This stays true only while "we never train on your data" and "we do not sell it" stay true. I read the directives, not the French articles that transpose this exception.

The rules on unfair terms do apply to the free plan (§5.2), and so do the LCEN notices (§3).

### 5.2 Terms clauses at risk (P3)

**Rule, verified.** In consumer contracts, "sont abusives les clauses qui ont pour objet ou pour effet de créer, au détriment du consommateur, un déséquilibre significatif" (Code de la consommation, art. L212-1, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032890812>). Art. R212-1 lists clauses presumed unfair with no possible rebuttal, including: "Supprimer ou réduire le droit à réparation du préjudice subi par le consommateur en cas de manquement par le professionnel à l'une quelconque de ses obligations" (6°) and "Réserver au professionnel le droit de modifier unilatéralement les clauses du contrat relatives à sa durée, aux caractéristiques ou au prix du bien à livrer ou du service à rendre" (3°) (<https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032807196>).

**Clauses concerned (inference).** Text read on the live terms and on commit `8bd07cb`, the Plus terms not yet published.

| Clause | Risk | Proposed direction |
|---|---|---|
| "provided as is … To the extent the law allows, HaveSomeCode is not liable for indirect losses" | R212-1 6°. A court would treat it as unwritten for a consumer. | Describe the service honestly (early service, no availability promise) without excluding liability for our own failures. |
| "Continuing to use Bagaj after a change means you accept it." | R212-1 3° for changes to features or price. | Announce changes by email with notice; the user may close the account, or cancel Plus, before they apply. |
| "We may change these limits, and we will show any change on that page." | R212-1 3° if limits drop for existing users. | Same notice rule; never delete content when limits drop (already the rule after a Plus cancellation). |

A clause judged unfair is ignored; the rest of the contract stands. This is why P3 is ranked before Plus is sold and not before launch.

### 5.3 Plus plan

**Verified.**

- 14-day withdrawal: "Le consommateur dispose d'un délai de quatorze jours pour exercer son droit de rétractation d'un contrat conclu à distance" (art. L221-18, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032226842/>). **The Plus terms already grant it with a full refund.**
- Pre-contract information: identity, "coordonnées postales, téléphoniques et électroniques", cancellation terms, "La possibilité de recourir à un médiateur de la consommation", and "les conditions, le délai et les modalités d'exercice de ce droit ainsi que le formulaire type de rétractation" (art. L221-5, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053310511>).
- Before the order, the seller recalls the main features, the price and the contract duration (art. L221-14, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032226854>).
- Online cancellation: "le professionnel met à la disposition du consommateur une fonctionnalité gratuite permettant d'accomplir, par voie électronique, la notification et les démarches nécessaires à la résiliation du contrat" (art. L215-1-1, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046190107>). **The payment card already plans "Cancel from Settings".**
- Mediator: "le professionnel garantit au consommateur le recours effectif à un dispositif de médiation de la consommation" (art. L612-1, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032224805>) and "Tout professionnel communique au consommateur … les coordonnées du ou des médiateurs compétents dont il relève" (art. L616-1, <https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032224762>).

**Not read today.** The exact wording required on the payment button (rest of art. L221-14) and the online "fonctionnalité de rétractation" that art. L221-5 7° refers to (art. L221-21). The builder of the payment card should read both before choosing the checkout wording.

### 5.4 French language (P4)

**Verified.** "Dans la désignation, l'offre, la présentation, le mode d'emploi ou d'utilisation, la description de l'étendue et des conditions de garantie d'un bien, d'un produit ou d'un service, ainsi que dans les factures et quittances, l'emploi de la langue française est obligatoire" (Loi n° 94-665, art. 2, <https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000006421210/>).

**Bagaj today.** The site, pricing, terms and privacy policy are in English only (`<html lang="en">`). The ChatGPT plugin listing has a French translation.

**Inference.** A French seller offering a paid service to French consumers needs a French version. An English version may stay next to it. GDPR Art. 12 points the same way: information must be "in clear and plain language" for the people addressed, and the first users are French.

## 6. EU AI Act

Source: Regulation (EU) 2024/1689, <http://publications.europa.eu/resource/celex/32024R1689>, as amended by Regulation (EU) 2026/1744 of 8 July 2026 ("Digital Omnibus on AI"), <http://publications.europa.eu/resource/celex/32026R1744>.

**Verified definitions.**

- AI system: "a machine-based system … that … infers, from the input it receives, how to generate outputs such as predictions, content, recommendations, or decisions" (Art. 3(1)).
- Provider: one "that develops an AI system or a general-purpose AI model … and places it on the market or puts the AI system into service under its own name" (Art. 3(3)).
- Deployer: one "using an AI system under its authority except where the AI system is used in the course of a personal non-professional activity" (Art. 3(4)).

**Does Bagaj have obligations? Inference: none today.**

- Bagaj stores and serves text. It calls no model and infers nothing (IDEA.md decision 1, "Backpack stores, the user's agent writes"; no model call exists in `worker/`). It is not an AI system and HaveSomeCode is not its provider.
- The transparency duties of Art. 50(1) (tell people they talk to an AI) and Art. 50(2) (mark generated content "in a machine-readable format") fall on "Providers" of the AI systems: Anthropic, OpenAI, Google.
- Art. 50(4) asks deployers to disclose AI-generated text only when it is "published with the purpose of informing the public on matters of public interest", and not where the content "has undergone a process of human review or editorial control and where a natural or legal person holds editorial responsibility". Personal users are outside the deployer definition. The terms already tell users: "Check texts before you send or publish them."
- AI literacy (Art. 4) concerns HaveSomeCode only as a user of AI tools for its own work. Since Regulation 2026/1744 the duty is to "take measures to support the development of AI literacy", and it "does not require providers or deployers to guarantee any specific level".

The Commission published guidelines on Art. 50 (C/2026/6005, <https://eur-lex.europa.eu/eli/C/2026/6005/oj/eng>). I did not analyse them for this inventory.

**Two points to keep in mind (inference).**

1. This holds only while Bagaj makes no model call. A server-side feature that generates or rewrites text would make HaveSomeCode a provider or deployer.
2. The MCP instructions on `origin/main` ask the agent to avoid habits that "make writing sound AI-generated". That is style advice and touches no machine-readable marking. Marketing should not promise text that "cannot be detected as AI": for business clients who publish public-interest content, Art. 50(4) disclosure can apply, and such a promise would point them the wrong way.

## 7. Digital Services Act

Source: Regulation (EU) 2022/2065, <http://publications.europa.eu/resource/celex/32022R2065>.

**Verified definitions.** Hosting service: "consisting of the storage of information provided by, and at the request of, a recipient of the service" (Art. 3(g)(iii)). Online platform: a hosting service that "stores and disseminates information to the public" (Art. 3(i)), where dissemination means making information available "to a potentially unlimited number of third parties" (Art. 3(k)).

**Inference.** Bagaj is a **hosting service** and **not an online platform**: a skill is served only to its owner's own agents. The platform duties (Section 3) do not apply.

| Duty | Applies? | Bagaj today | Fix |
|---|---|---|---|
| Art. 6: no liability for stored content without "actual knowledge of illegal activity or illegal content" | Protection, yes | n/a | Act quickly when notified |
| Art. 11: "a single point of contact" for authorities, made public | Yes | Not published | One line on the legal notice page: the email address and the languages accepted (French, English) |
| Art. 12: a contact point for users, "by electronic means and in a user-friendly manner" | Yes | The support page gives an email address | Label it on the legal notice page |
| Art. 14: terms state "any restrictions that they impose" on user content and the moderation rules | Yes | Terms say "Do not use Bagaj for anything unlawful or to harm others" and "We may suspend an account that breaks these terms" | Add one sentence: we do not review skills; we act on notices and on legal orders |
| Art. 15: yearly transparency report | **No** | n/a | Art. 15(2) exempts "micro or small enterprises" |
| Art. 16: a way "to allow any individual or entity to notify them of the presence … of specific items of information that the individual or entity considers to be illegal content" | Yes | No stated channel | Say on the legal notice page that notices go to the contact address |
| Art. 17: "a clear and specific statement of reasons" when content is removed or an account suspended | Yes | Not stated | Add to the terms: when we suspend an account or remove a skill, we tell you why and how to contest |
| Art. 18: inform the police of a suspected "criminal offence involving a threat to the life or safety of a person" | Yes | n/a | Line in Annex B |

Because skills are private, notices from third parties will be rare. The duties still exist and cost four sentences in total. They are folded into L1 (legal notice page) and the terms rewrite P3.

## 8. Directory policies

### 8.1 Claude: Anthropic Software Directory Policy

Source: <https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy>. The older "MCP Directory Policy" page says, dated 15 April 2026, that it "has been consolidated into the Anthropic Software Directory Policy".

| Requirement (verified quote) | Bagaj today |
|---|---|
| "must provide a clear, accessible privacy policy link explaining data collection, usage, and retention" | Done. Retention becomes exact with L2. |
| "Software must only collect data from the user's context that is necessary to perform their function. Software must not collect extraneous conversation data, even for logging purposes." | Done by design: Bagaj receives only the skill the agent saves (decision 1). Keep it that way: never log tool arguments. |
| "Developers must provide a standard testing account with sample data" | Done: a review account with one `my-voice` skill exists (`plugin/README.md`). |
| "at least three working examples of prompts or use cases" | The ChatGPT package has five positive cases; reuse three. |
| "MCP servers must provide all applicable annotations for their tools, in particular readOnlyHint, destructiveHint, and title" | Done (`worker/mcp.ts`). |
| "Developers must verify that they own or control any API endpoint, domain" | Done: bagaj.io belongs to the publisher. |

### 8.2 ChatGPT: OpenAI app submission guidelines

Sources: <https://developers.openai.com/apps-sdk/app-submission-guidelines> and <https://developers.openai.com/plugins/deploy/submission>.

| Requirement (verified quote) | Bagaj today |
|---|---|
| "a clear, published privacy policy explaining, at minimum, the categories of personal data collected, the purposes of use, the categories of recipients, data retention timelines, and any controls offered to your users" | Mostly done. L2 and L3 complete recipients and retention. |
| "Gather only the minimum data required to perform the plugin's function." | Done. |
| Do not collect "Restricted Data": payment card data, "Protected health information", "Government identifiers", "Access credentials and authentication secrets" | Bagaj does not ask for these. A user could paste them into a skill. Add to the MCP instructions: never save passwords, keys or ID numbers in a skill (builder, small, with L4). |
| No "metadata collection such as timestamps, IP addresses, or query patterns—unless explicitly disclosed, narrowly scoped, subject to meaningful user control" (4.3) | Disclosed: the privacy page lists session IP address, user agent and the "last used" date of each connected app. Do not add more. |
| "You must provide customer support contact details" | Done: `https://bagaj.io/support`. |
| "Complete individual or business verification … to publish under your name or a company name" | Open: card t_c5d135cb (redo the OpenAI Business verification). The verified name should match the legal notice (L1). |
| "Plugins may not explicitly target children under 13." | Fine. |
| "Selling digital products or services—including subscriptions … is not allowed"; "Plugins must not display subscription plans, initiate new subscriptions, or promote upgrades." A plugin "may explain" that a feature needs another plan. | **P5.** Applies once Plus exists. |

### 8.3 Google sign-in

Sources: <https://developers.google.com/terms/api-services-user-data-policy> and <https://support.google.com/cloud/answer/13464321>.

**Verified.** For brand verification, "The homepage must describe your app's functionality", "The Privacy Policy should be hosted within the domain that hosts your homepage" and "should be linked on your homepage". Bagaj meets this: the landing page footer links `/privacy` on bagaj.io (`LegalFooter` in `web/src/App.tsx`). The footer is drawn by JavaScript, so a reviewer that does not run scripts would not see it. The disclosure duty is L3.

Gemini has no public directory for third-party MCP servers that I could find in Google's developer terms. Nothing to submit there.

## 9. EU Data Act (short note)

**Verified.** Regulation (EU) 2023/2854 (<http://publications.europa.eu/resource/celex/32023R2854>) sets switching rules for a "data processing service", defined as "a digital service that is provided to a customer and that enables ubiquitous and on-demand network access to a shared pool of configurable, scalable and elastic computing resources" (Art. 2(8)). Cloudflare publishes a "Data Act Addendum" among its customer contracts.

**Not established.** Whether a small skill store counts as such a service. If it does, business contracts need clauses on switching and export. Bagaj's open SKILL.md format already makes the export itself easy (question 3 in §10).

## 10. Three questions for a lawyer

One hour with a French tech lawyer covers these. Each has a cheap default in place meanwhile.

1. **Host retention.** Does LCEN art. 6 V and décret 2021-1362 require Bagaj, whose stored content is private to each user, to keep name and email for five years after an account ends, and to log each skill save for one year? Default meanwhile: the reserving sentence of L5.
2. **Liability clause.** Which wording limits HaveSomeCode's liability on a free and a €4 consumer plan without falling under art. R212-1 6°? Default meanwhile: P3.
3. **Roles and Data Act.** For business clients, is HaveSomeCode a processor for skill content, and do the Data Act switching rules apply? This shapes the DPA (B1).

## Annex A. Draft record of processing (GDPR Art. 30(1))

Controller: [legal name and address, see L1], trading as HaveSomeCode. Contact: z@havesomecode.io. No DPO.

| | 1. Accounts and sign-in | 2. Skill storage and delivery | 3. Security and request logs |
|---|---|---|---|
| Purpose | Create the account, sign the user in, answer requests | Store the user's skills and serve them to the AI apps the user connects | Keep sessions, protect accounts, diagnose errors |
| Legal basis | Contract (Art. 6(1)(b)) | Contract (Art. 6(1)(b)) | Legitimate interest (Art. 6(1)(f)) |
| People | Users | Users; other people a user mentions in a skill | Users and visitors |
| Data | Name, email, password hash, Google account identifier and profile picture, settings | Skill text, version history, state and image, connected app name, connection date, last-used date, hashed tokens | Session IP address and user agent, Cloudflare request logs |
| Recipients | Cloudflare (processor); Google when the user chooses Google sign-in | Cloudflare (processor); the AI provider the user connects | Cloudflare (processor) |
| Transfers outside the EU | Cloudflare, Inc. (US): Data Privacy Framework and standard contractual clauses in Cloudflare's DPA | Same; AI provider in the US at the user's request | Same |
| Retention | Until account deletion [plus any legal retention, question 1] | Until the user deletes the skill or the account; access tokens 1 hour, refresh tokens 60 days | Sessions 7 days after last use; logs 3 days |
| Security | HTTPS, encryption at rest (Cloudflare D1), hashed passwords and tokens | Same; access by OAuth 2.1 with PKCE, per-user tokens | Same |

Usage measurement (since 2 December 2026, §4.1): purpose, know whether Bagaj is used and what to improve; legal basis, legitimate interest; data, visit counts and pseudonymous product events; recipient, Cloudflare (processor); retention, 3 months for events.

**4. Plus subscription (added 2 December 2026, goes live with the payment).** Purpose: take the monthly payment, apply cancellation and withdrawal. Legal basis: contract (Art. 6(1)(b)); accounting duties of the payment provider. People: users who subscribe. Data: email sent to Stripe; Stripe customer and subscription identifiers, subscription status, start date and end of paid period stored by Bagaj; card and billing data held by Stripe only. Recipient: Stripe Payments Europe, Limited (Ireland), which also acts for its own purposes (fraud, accounting) under its privacy policy. Transfers outside the EU: Stripe, LLC (US), certified under the Data Privacy Framework per stripe.com/legal/data-privacy-framework (read 2 December 2026; not yet looked up on dataprivacyframework.gov); standard contractual clauses in Stripe's data transfers addendum. Retention: identifiers until account deletion; payment records at Stripe for the legal period. Security: card data never reaches Bagaj; HTTPS; hosted Stripe payment page.

Update this table when an email sender or "Sign in with ChatGPT" is added.

## Annex B. Draft breach procedure

1. Write down the time you learned of it and what is known. Keep this note even if no notification follows (Art. 33(5)).
2. Stop the leak: revoke tokens (`DELETE FROM oauth_tokens`), end sessions, rotate `AUTH_SECRET` and the Cloudflare API token.
3. Decide whether there is a risk for the people concerned. Skills can hold personal writing, so assume yes unless the data never left Cloudflare.
4. If there is a risk, notify the CNIL within 72 hours of learning of it, through its online form (<https://www.cnil.fr/fr/violations-de-donnees-personnelles-les-regles-suivre>). A first partial notice is allowed.
5. If the risk is high, email the affected users in plain words: what happened, what data, what to do.
6. For a business client, tell the client without undue delay; the client notifies the authority.
7. If stored content suggests a threat to someone's life or safety, inform the police (DSA Art. 18).

## Annex C. What was checked, and limits

**Read in the repository** (branch base `dfe8688`; `origin/main` moved to `6c17f44` during the research): `IDEA.md`, `docs/legal/privacy.md`, `terms.md`, `support.md`, `docs/ARCHITECTURE.md`, `wrangler.jsonc`, `worker/index.ts`, `worker/api.ts`, `worker/oauth.ts`, `worker/mcp.ts`, `worker/instructions.ts`, `worker/migrations/0001_init.sql`, the sign-up form in `web/src/App.tsx`, `plugin/plugin.json`, `plugin/README.md`. The Plus terms were read on commit `8bd07cb` (branch `t_62ce9f67`, not merged). The payment card t_aa05bbc3 was running when this file was written.

**Checked on the live site:** `https://bagaj.io/`, `/privacy/`, `/terms/`, `/support/`, `/mentions-legales`, `/legal`, `/api/auth-providers`, `/api/auth/get-session`. The live terms are still the version without Plus.

**Not checked:**

- the live database content and its location (no access used);
- the Cloudflare account plan, which sets log retention at 3 or 7 days;
- whether each US company is on the Data Privacy Framework list today;
- tax rules (VAT on Plus, invoices), which are outside this inventory;
- the laws of countries other than France and the EU. A user in the UK, Switzerland or the US brings other rules.

**Legal texts.** EU texts were read at the Publications Office of the EU, by CELEX number, because eur-lex.europa.eu answered automated requests with a bot check. The same texts are on EUR-Lex under the same numbers. French texts were read on Légifrance. All on 2 December 2026. Every quote in this file was checked by script against the saved copy of its source. Article L221-14 was read only in part.
