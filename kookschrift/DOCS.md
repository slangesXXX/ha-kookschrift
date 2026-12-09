# Kookschrift in Home Assistant

## Installeren
1. Ga in Home Assistant naar Instellingen > Apps > App installeren.
2. Kies rechtsboven het menu met drie puntjes > Repositories en voeg `https://github.com/slangesXXX/ha-kookschrift` toe.
3. Installeer Kookschrift, start de app en zet "Weergeven in zijbalk" aan.

## Instellingen
- **Anthropic API-sleutel:** alleen nodig om foto's, links en tekst te laten lezen. Het gebruik wordt apart van een Claude-abonnement afgerekend.
- **Boodschappenlijst:** takenlijst waar de knop "Naar Home Assistant" producten op zet.
- **Melding als een timer klaar is:** bijvoorbeeld `notify.mobile_app_ipad`. De server bewaakt de timers, dus de melding komt ook als de tablet op slot staat.

## Automatisering
Als een timer afloopt, stuurt Kookschrift de gebeurtenis `kookschrift_timer_klaar` met `timer` en `recept`. Voorbeeld:

```yaml
triggers:
  - trigger: event
    event_type: kookschrift_timer_klaar
actions:
  - action: light.turn_on
    target:
      entity_id: light.JOUW_KEUKENLAMP
    data:
      flash: long
```

## Recepten overzetten
Kies in de versie bij Claude Instellingen > Bewaar kopie, en hier Instellingen > Zet kopie terug. De twee versies werken daarna los van elkaar.

## Updaten
Een nieuwe versie op GitHub verschijnt vanzelf als update in Home Assistant. Je recepten en foto's staan in de gegevensmap van de app en gaan mee in de back-ups van Home Assistant.

## Delen instellen
Dit doe je één keer en kost ongeveer vijf minuten. Je Home Assistant blijft dicht: er komt alleen een versleutelde kopie op een aparte GitHub-pagina. De sleutel staat in de link zelf.

1. Maak op https://github.com/new een repository met de naam `kookschrift-delen`. Kies Public en zet "Add a README file" aan.
2. Ga in die repository naar Settings > Pages. Kies bij Branch `main` en klik op Save.
3. Maak op https://github.com/settings/personal-access-tokens/new een token. Kies bij Repository access "Only select repositories" en dan alleen `kookschrift-delen`. Geef bij Repository permissions alleen Contents de toegang "Read and write". Kies als verloopdatum maximaal een jaar.
4. Vul in Home Assistant bij Kookschrift > Configuratie de repository in (`jouwnaam/kookschrift-delen`) en plak het token bij de GitHub-sleutel. Sla op en start de app opnieuw.

Gebruik niet de repository van de app zelf: wie dat token zou hebben, kan dan ook de app aanpassen.

## Delen gebruiken
- De allereerste link werkt pas als GitHub de pagina heeft klaargezet. Dat duurt meestal een paar minuten, soms tien. De app laat zien wanneer het zover is.
- Open een recept en kies Delen. In het overzicht staat Deel alles, en als je een kookboek kiest Deel dit kookboek.
- Mee gaan ingrediënten, stappen en foto's van het gerecht. Notities, sterren en foto's van het originele recept niet.
- Wijzigingen gaan binnen ongeveer een kwartier mee. De voorbeeldrecepten gaan alleen mee als je ze zelf hebt aangepast of los deelt.
- Stoppen kan bij het recept of via Instellingen > Wat je deelt. De versleutelde kopie blijft wel in de geschiedenis van de repository staan. Wil je die ook weg, verwijder dan de hele repository.

## Privacy en beveiliging
- De broncode op GitHub is openbaar, je recepten en foto's niet. Die staan alleen in de gegevensmap van de app op jouw Home Assistant.
- De app is alleen bereikbaar via Home Assistant, voor iedereen die daar kan inloggen. Er gaat geen poort open.
- Alleen als je een recept laat inlezen, gaat die tekst of foto naar Claude (Anthropic).
- Alleen wat je zelf deelt, staat versleuteld op je GitHub-pagina. Wie de link heeft, kan het lezen.
- In de gegevensmap staat onder `kopie` een dagelijkse kopie van de laatste zeven dagen.
