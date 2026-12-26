# Politique de confidentialité de Bagaj

Dernière mise à jour : 26 décembre 2026

Bagaj est édité par HaveSomeCode. Il conserve les compétences (skills) que votre agent IA utilise, par exemple une compétence « ma voix » qui décrit votre façon d'écrire, et les lui renvoie via MCP. Cette page explique ce que nous gardons, où cela va, combien de temps nous le gardons et comment le faire supprimer.

## Ce que nous conservons

- **Les informations de votre compte :** l'adresse e-mail et le nom que vous avez donnés à l'inscription. Nous les utilisons pour vous connecter et pour vous écrire au sujet de votre compte. Il nous faut les deux pour créer un compte.
- **La connexion Google.** Si vous choisissez « Continuer avec Google », Google nous transmet votre nom, votre adresse e-mail et votre photo de profil. Nous les enregistrons dans votre compte.
- **Vos compétences.** Chaque compétence est un fichier Markdown, avec son historique de versions.
- **L'état d'une compétence**, pour celles qui en gardent un. C'est un court texte qui dit où vous en êtes, par exemple ce qui est prévu et ce que vous avez décidé. Votre agent IA le met à jour au fil de votre travail, et vous pouvez le lire, le modifier ou le vider sur la page de la compétence. Nous gardons le texte actuel et le précédent, pour que vous puissiez revenir en arrière.
- **L'image d'une compétence**, si vous en ajoutez une. Votre navigateur la recadre en petit carré et l'encode à nouveau avant de l'envoyer, ce qui retire les informations qu'une photo contient, comme le lieu où elle a été prise. Nous ne recevons que cette petite image, jamais le fichier d'origine. Vous seul pouvez la voir, une fois connecté à Bagaj, et elle n'est pas envoyée à votre IA.
- **Vos réglages**, par exemple si les mises à jour des compétences s'appliquent automatiquement et si les citations mot pour mot sont autorisées. Nous gardons aussi la fréquence à laquelle votre IA propose un ménage de vos compétences, la date de sa dernière proposition et celle de votre dernier ménage.
- **Les sessions de connexion.** Pour chaque session, nous enregistrons l'adresse IP et le user agent du navigateur d'où elle a été ouverte. Nous les utilisons pour vous garder connecté et protéger votre compte.
- **Les applications d'IA connectées.** Pour chaque application que vous connectez à Bagaj (Claude, ChatGPT ou autre), nous gardons son nom, la date de connexion et la date de dernière utilisation. Nous gardons aussi les jetons d'accès qui lui permettent d'atteindre vos compétences, sous forme hachée.
- **Votre abonnement Plus.** Si vous vous abonnez, nous gardons vos identifiants client et abonnement Stripe, l'état de l'abonnement, sa date de début et la date de fin de la période payée. Vous saisissez votre carte bancaire sur la page de paiement de Stripe, et ses données ne nous parviennent jamais.
- **Les journaux de requêtes.** Cloudflare, qui héberge Bagaj, journalise les requêtes faites au service (voir « Qui reçoit vos données »).

Bagaj dépose un seul type de cookie : celui qui vous garde connecté. Le service en a besoin pour fonctionner, il n'y a donc pas de bandeau de cookies. Bagaj n'affiche aucune publicité.

## Comment nous mesurons l'usage

- **Les visites sur bagaj.io** sont comptées avec Cloudflare Web Analytics. Il ne dépose aucun cookie, ne stocke rien sur votre appareil et ne vous suit pas d'un site à l'autre.
- **L'usage du service.** Nous enregistrons quelques événements pour savoir si Bagaj est utile : un compte a été créé (avec Google ou par e-mail), une application d'IA a été connectée (Claude, ChatGPT, Codex, Copilot, Gemini ou autre), un outil Bagaj a été appelé (son nom et s'il a fonctionné), une compétence a été créée ou modifiée. Chaque événement porte un code dérivé de votre compte, pas votre e-mail ni votre nom. Il ne contient jamais le texte de vos compétences, ni leur état, ni ce que vous demandez à votre agent.
- **Les pannes sur bagaj.io.** Quand quelque chose échoue sur une page (une erreur, une connexion ratée, une page qui n'existe pas), votre navigateur nous indique le type de panne et le type de page concerné. Ce signalement ne dépose aucun cookie et ne contient ni e-mail, ni nom, ni nom ou texte de compétence, ni rien qui vous identifie, vous ou votre compte.

Nous ne conservons pas les textes que vous collez dans votre conversation ni les brouillons que votre agent écrit. Ils restent dans votre échange avec votre fournisseur d'IA. Une compétence ou son état n'arrive chez Bagaj que lorsque votre agent l'enregistre.

## Comment c'est protégé

Tout transite en HTTPS et est chiffré au repos. Bagaj n'est pas « zero-knowledge » : notre service peut lire vos compétences, leur état et leur image pour vous les fournir. Comme ils peuvent contenir des informations vous concernant, évitez d'y mettre ce que vous ne voudriez pas voir stocké sur un service hébergé.

## Ce que nous faisons de vos données

- Nous les utilisons pour faire fonctionner Bagaj, et rien d'autre.
- Nous n'entraînons jamais de modèle sur vos données.
- Nous ne les vendons pas.

## Base légale

- **Pour faire fonctionner votre compte et vos compétences** (informations du compte, données de connexion Google, compétences, leur état et leur image, réglages, applications connectées, abonnement Plus). C'est nécessaire pour fournir le service auquel vous vous êtes inscrit. La base légale est le contrat entre vous et nous.
- **Pour assurer la sécurité du service** (adresse IP et user agent de vos sessions, journaux de requêtes). Nous avons un intérêt légitime à protéger les comptes et à repérer les pannes. Vous pouvez vous y opposer (voir « Vos droits »).
- **Pour mesurer l'usage** (comptage des visites, événements d'usage et signalements de panne ci-dessus). Nous avons un intérêt légitime à savoir si Bagaj est utile et ce qu'il faut améliorer. Vous pouvez vous y opposer (voir « Vos droits »).

## Votre fournisseur d'IA

Quand votre agent charge une compétence, celle-ci et son état sont envoyés au fournisseur d'IA que vous avez connecté (Claude, ChatGPT, Gemini ou autre). À partir de là, les conditions et la politique de confidentialité du fournisseur s'appliquent. Nous ne contrôlons pas ce qu'il en fait.

## Qui reçoit vos données

- **Cloudflare** héberge Bagaj et traite les requêtes qui lui sont adressées, y compris les journaux de requêtes qu'il conserve, le comptage des visites, les événements d'usage et les signalements de panne.
- **Google**, si vous utilisez « Continuer avec Google ». Google nous indique votre nom, votre adresse e-mail et votre photo de profil, et apprend que vous vous connectez à Bagaj. La politique de confidentialité de Google s'applique à ce qu'il en fait.
- **Stripe Payments Europe, Limited** (Irlande), si vous vous abonnez à Plus. Nous lui envoyons votre adresse e-mail. Il recueille votre carte bancaire et vos informations de facturation, traite le paiement et nous indique s'il a abouti. Pour les données de paiement qu'il conserve pour ses propres besoins, comme la prévention de la fraude et la comptabilité, la politique de confidentialité de Stripe s'applique (stripe.com/privacy).
- **Le fournisseur d'IA que vous connectez** reçoit les compétences que votre agent charge, avec leur état.

Personne d'autre ne les reçoit.

## En dehors de l'Union européenne

Cloudflare, Inc., Google LLC et Stripe, LLC (la maison mère américaine de Stripe) sont des sociétés américaines. Elles figurent sur la liste du cadre de protection des données UE-États-Unis (Cloudflare et Google vérifiés le 2 décembre 2026 sur dataprivacyframework.gov ; la certification de Stripe lue le même jour sur stripe.com/legal/data-privacy-framework), que la Commission européenne reconnaît comme offrant un niveau de protection adéquat.

Les fournisseurs d'IA sont aussi américains. Quand votre agent charge une compétence, elle part avec son état chez le fournisseur que vous avez choisi, à votre demande, selon ses propres conditions.

## Combien de temps nous les gardons

- Votre compte, vos compétences, leur historique de versions et vos réglages sont conservés jusqu'à ce que vous les supprimiez ou que vous nous demandiez de supprimer votre compte.
- L'état d'une compétence est conservé jusqu'à ce que vous supprimiez la compétence. Quand il est modifié ou vidé, le texte remplacé est gardé jusqu'à la modification suivante, puis effacé.
- L'image d'une compétence est conservée jusqu'à ce que vous la remplaciez, la retiriez ou supprimiez la compétence.
- Les sessions de connexion expirent 7 jours après leur dernière utilisation. Une session expirée ne vous connecte plus.
- Les jetons d'accès des applications connectées durent 1 heure. Les jetons de renouvellement durent 60 jours. Passé ce délai, l'application doit être reconnectée.
- Les journaux de requêtes sont conservés par Cloudflare 7 jours au maximum.
- Les événements d'usage sont conservés par Cloudflare 3 mois.
- Les identifiants de votre abonnement Plus restent avec votre compte. Stripe conserve les justificatifs de paiement pendant la durée que la loi impose.
- La loi peut nous obliger à garder certaines données d'identification plus longtemps (voir « Suppression de vos données »).

## Vos droits

Selon le RGPD, vous pouvez :

- demander une copie des données que nous détenons sur vous (accès) ;
- faire corriger des données inexactes (rectification) ;
- faire supprimer vos données (effacement) ;
- nous demander de limiter l'usage de vos données pendant l'examen d'une demande (limitation) ;
- recevoir vos compétences, leur état, leur image et vos réglages dans un format portable (portabilité) ;
- vous opposer à certains usages de vos données (opposition).

Vous pouvez aussi nous indiquer ce qu'il doit advenir de vos données après votre décès.

Pour exercer l'un de ces droits, écrivez à z@havesomecode.io depuis l'adresse avec laquelle vous vous êtes inscrit. Nous répondons sous un mois.

Si vous estimez que nous avons mal traité vos données, vous pouvez adresser une réclamation à la CNIL (cnil.fr).

## Suppression de vos données

Vous pouvez nous demander de supprimer votre compte à tout moment. Nous supprimons l'e-mail et le nom de votre compte, vos compétences, leur état, leur image et leur historique de versions, vos réglages et vos sessions de connexion. La [page de support](support.md) explique comment faire.

Nous pouvons conserver les données d'identification que la loi française impose aux hébergeurs de garder, pendant la durée qu'elle fixe.

## Qui est responsable

Bagaj est édité par HaveSomeCode, responsable des données décrites sur cette page. Contact : z@havesomecode.io.

## Modifications

Si cette politique change, nous mettons à jour la date ci-dessus.

## Contact

z@havesomecode.io
