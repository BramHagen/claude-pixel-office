# Pixelkantoor voor Claude Code

*A pixel-art office that shows your running Claude Code sessions as little characters at their desks. The interface is in Dutch.*

![Het 3D-kantoor in de demo: poppetjes typen, steken hun hand op, spelen pool en zitten op de bank bij de tv](docs/kantoor-3d.png)

Elke Claude Code-sessie die op je computer draait, krijgt een bureau met een poppetje:

- **Typt** als de sessie aan het werk is.
- **Drinkt koffie** en loopt rond als de sessie klaar is.
- **Steekt zijn hand op** als de sessie op jou wacht (een vraag of toestemming).

Er zijn twee versies:

- **2D** op `http://localhost:4777/`: één pagina met pixelbureaus.
- **3D** op `http://localhost:4777/3d/`: een voxelkantoor (three.js) met keuken, zithoek en spelletjes.

Het pixelkantoor **leest alleen**. Het verandert niets aan je sessies of transcripten en schrijft alleen in zijn eigen map `data/`. Er is één uitzondering, en alleen als jij erom vraagt: het kan `@coderabbitai review` als opmerking op je eigen PR zetten (zie [CodeRabbit](#coderabbit)).

## Wat je nodig hebt

- Windows, Linux of macOS. Wat per systeem werkt:

  | | Windows | Linux | macOS |
  |---|---|---|---|
  | Kantoor, sessies, git, PR's | ja | ja | ja |
  | Klik op bureau: terminal naar voren | ja (PowerShell) | alleen onder sway | nee |
  | Nieuwe sessie starten | Windows Terminal | eerste bekende terminal, of `PIXEL_TERMINAL` | met `PIXEL_TERMINAL` (niet getest) |

  `PIXEL_TERMINAL` is het commando voor een nieuwe terminal, met `{dir}` voor de map, bijvoorbeeld `PIXEL_TERMINAL="foot -D {dir} claude"`.
- [Node.js](https://nodejs.org/) 18 of nieuwer. Er zijn geen npm-pakketten nodig.
- [Claude Code](https://claude.com/claude-code).
- Optioneel: de [GitHub CLI](https://cli.github.com/) (`gh`), ingelogd, voor de PR-lampjes en het aquarium.

## Starten

```sh
node server.mjs
```

Open daarna `http://localhost:4777/3d/`.

Op Windows kun je ook dubbelklikken op `start.vbs`. Die start de server onzichtbaar en opent de pagina in een eigen venster zonder tabbladen (Chrome of Edge). Geef `/3d/` mee als argument voor de 3D-versie (handig in een snelkoppeling). `stop.cmd` stopt de server weer.

De server luistert alleen op `127.0.0.1`. Een andere poort kies je met de omgevingsvariabele `PORT`.

### Je echte limieten (optioneel)

Claude Code geeft je 5-uurs- en weeklimiet alleen door aan een statusregel. Wil je die in het kantoor zien, zet dit dan in `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "node C:/pad/naar/claude-pixel-office/statusline.mjs" }
```

De statusregel toont de limieten onderaan je terminal en bewaart ze in `data/limits.json`. Zonder statusregel schat het kantoor je verbruik uit de transcripten.

## Waar de gegevens vandaan komen

| Wat | Bron |
|---|---|
| Sessies en hun status | `~/.claude/sessions/*.json` |
| Wat een sessie doet, vragen, context | de transcripten in `~/.claude/projects/` |
| Branch, niet-gecommitte bestanden | `git status` en `git log` in de map van de sessie |
| PR-status en checks | `gh pr view` |
| Aquarium: je gemergde PR's van deze week | `gh pr list --author @me --state merged` |
| CodeRabbit: wanneer is er een review vrij | `gh api graphql`: de berichten en de check van CodeRabbit op je open PR's |
| Commitboom: je commits van vandaag | `git log --all --author=<jouw e-mail>` |
| Limieten | `data/limits.json` (van de statusregel) |
| Slack: ongelezen directe berichten | de Slack-API, met een token in `data/slack.json` (zie [Slack](#slack)) |
| Graylog op de tv | de Graylog-API; zet de link van je dashboard en een token in `data/graylog.json`: `{ "dashboard": "https://…/dashboards/<id>", "token": "…" }`. Wanneer een cijfer rood knippert, staat bovenin `graylog.mjs` |

Alles wat het kantoor zelf bijhoudt (een dagboek per dag, de repo's die het zag, je limieten) staat in `data/`. Die map gaat niet mee in git.

## In het 3D-kantoor

- **Klik op een poppetje:** met pauze loop je met hem mee in de eerste persoon; aan het werk kijk je mee op zijn scherm.
- **Klik op een bureau:** brengt de terminal van die sessie naar voren. Het lege bureau met de groene plus opent een nieuwe sessie.
- **Klik op het whiteboard, de klok, de posters, het prijzenbord of het dartbord:** zoomt in. Terug met Esc.
- **Instellingen:** zet elk onderdeel aan of uit en kies per repo een hoofddeksel en shirtkleur.
- **Legenda:** op het prikbord staat wat alle lampjes, briefjes en tekens betekenen.

In de pauze drinken de poppetjes koffie, kletsen ze, spelen ze pingpong, pool en darts, aaien ze de kat en gooien ze papieren vliegtuigjes. Wordt een PR gemerged, dan komt de pizzabezorger. Zit je limiet op 100%, dan begint de brandoefening.

### CodeRabbit

Gebruik je [CodeRabbit](https://www.coderabbit.ai/), dan houdt het PR-bord bij wanneer er weer een review vrij is. CodeRabbit heeft daar geen API voor, maar schrijft het wel in zijn berichten op je PR's; die leest het kantoor.

- **Op het bord** staat een aftelklok, en het konijn erboven springt zodra er een review vrij is en een PR erop wacht.
- **Klik op het bord** voor de wachtrij. Per PR kun je de review starten, klaarzetten tot het kan, of overslaan.
- **Meldingen:** staan ze aan, dan krijg je er een als er een review vrijkomt. Een klik erop start de review.
- **Automatisch starten** (staat standaard uit) plaatst zelf `@coderabbitai review` zodra het kan, ook als de pagina dicht is. Alleen op je eigen PR's die CodeRabbit de afgelopen drie dagen door de limiet weigerde, één tegelijk, geen concepten, en hooguit vier keer per commit.

Het gebruikt alleen je inbegrepen reviews. Het vinkje "Run on-demand review" in het bericht van CodeRabbit kost geld; dat raakt het kantoor niet aan.

De regels staan in `coderabbit.mjs`. Testen: `node --test coderabbit.test.mjs`. Met `RABBIT_DRY=1` plaatst de server niets op GitHub.

### Slack

Heb je een ongelezen direct bericht in Slack, dan landt er een postduif op de vensterbank. Het rode getal erboven zegt hoeveel het er zijn. Klik op de duif om te zien van wie, en open van daaruit de chat. Heb je alles gelezen, dan vliegt hij weer weg.

Instellen (eenmalig):

1. Ga naar [api.slack.com/apps](https://api.slack.com/apps), kies **Create New App** en dan **From a manifest**. Kies je workspace en plak dit:

   ```json
   {
     "display_information": { "name": "Pixelkantoor" },
     "oauth_config": { "scopes": { "user": ["im:read", "users:read"] } }
   }
   ```

2. Installeer de app in je workspace. Soms moet een beheerder dat eerst goedkeuren.
3. Kopieer bij **OAuth & Permissions** het **User OAuth Token** (begint met `xoxp-`) en zet het in `data/slack.json`: `{ "token": "xoxp-…" }`. Herstarten hoeft niet.

Goed om te weten:

- **Alleen lezen.** De app ziet met wie je chats hebt, hoeveel er ongelezen is en hoe mensen heten. Versturen of als gelezen markeren kan hij niet.
- **Geen berichttekst.** Slack stuurt de tekst van het laatste bericht wel mee, maar de server gooit die meteen weg. Het token blijft in de server.
- **Alleen chats met één persoon of app.** Groepschats, kanalen en @-vermeldingen tellen niet mee.
- **Eén keer per minuut**, en alleen als de pagina open is. Heb je heel veel chats, dan kan een bericht in een oude chat een paar minuten later opvallen, omdat Slack een limiet heeft op het aantal vragen.

Testen: `node --test slack.test.mjs`.

### Testlinks

Voor het uitproberen zonder echte sessies: `/3d/?demo`. Daarnaast onder meer `?pongnow`, `?poolnow`, `?dartsnow`, `?pizzanow`, `?planenow`, `?catnow=pet`, `?drill`, `?tv`, `?prboard&rabbit=free`, `?slack=nieuw`, `?slackpanel`, `?debug` en `?focus=aquarium`.

## Licentie

MIT, zie [LICENSE](LICENSE) en [NOTICE](NOTICE). three.js staat in `3d/vendor/` met zijn eigen MIT-licentie.

Het AdCalls-logo en de naam AdCalls op het neonbord zijn van AdCalls en vallen niet onder deze licentie.
