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

## Privacy en beveiliging
- De broncode op GitHub is openbaar, je recepten en foto's niet. Die staan alleen in de gegevensmap van de app op jouw Home Assistant.
- De app is alleen bereikbaar via Home Assistant, voor iedereen die daar kan inloggen. Er gaat geen poort open.
- Alleen als je een recept laat inlezen, gaat die tekst of foto naar Claude (Anthropic).
- In de gegevensmap staat onder `kopie` een dagelijkse kopie van de laatste zeven dagen.
