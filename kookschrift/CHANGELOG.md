# Wijzigingen

## 1.3.5
- De gedeelde link werkt weer: in 1.3.4 bleef de leespagina leeg met alleen "Kookschrift" in beeld, omdat de beveiliging het script ervan blokkeerde

## 1.3.4
- Oudere iPads (iPadOS 16) laten je eigen recepten weer zien, ook in een gedeelde link. Daar bleven alleen de voorbeelden over, of stond er dat je kookschrift leeg was
- Fouten van een apparaat komen met hun volledige melding in het logboek

## 1.3.3
- De app laadt altijd de nieuwste versie van de koppeling met Home Assistant, ook als het apparaat een oude bewaard had
- Fouten op een apparaat komen in het logboek van de app, zodat ze te vinden zijn
- Nog meer ondersteuning voor oudere iPads

## 1.3.2
- Werkt nu ook op oudere iPads en browsers (vanaf iOS 12). Daar bleef het scherm leeg met alleen "Kookschrift" bovenin

## 1.3.1
- Delen: de app controleert zelf of GitHub de pagina al toont en zegt wanneer de link werkt. De eerste keer kan dat tot tien minuten duren
- Links laten nooit meer een oude, bewaarde versie van de pagina zien

## 1.3.0
- Delen: maak een link naar één recept, een kookboek of al je recepten. Anderen kunnen meelezen en koken, zonder account en zonder iets te wijzigen
- Wat je deelt blijft vanzelf bij, en je stopt ermee met één knop
- Een link of boodschappenlijst kopiëren werkt nu ook zonder https

Delen moet je één keer instellen, zie Documentatie.

## 1.2.0
Beveiliging
- Alleen de eigen scripts van de app mogen draaien en de pagina haalt niets meer van andere websites, ook geen lettertypen
- De server draait niet meer als beheerder en weigert verzoeken vanaf andere websites
- Links inlezen: alleen openbare websites, met een tijdslimiet, en bestand tegen kwaadaardige pagina's
- Nieuwe versie van de pdf-lezer, en strengere controle op reservekopieën en foto's

Betrouwbaarheid
- Dagelijkse kopie van je recepten (zeven dagen) en automatisch herstel als het bestand beschadigd raakt
- Valt de verbinding weg, dan loopt alles door en worden wijzigingen daarna alsnog bewaard
- Foto's van verwijderde recepten worden na 30 dagen opgeruimd

Verbeterd
- Notities en boodschappen raken niet meer kwijt als het scherm tijdens het typen ververst
- Tijden als "1,5 uur" en "1½ uur" geven de juiste timer, en "klaar om" werkt ook na middernacht
- Een half aangepast recept wordt niet meer ongemerkt overschreven
- Reservekopie bevat ook je winkels, en op een tablet bewaar je hem via het deelmenu
- Accenten op oudere websites worden goed gelezen

## 1.1.1
- Voedingswaarde bij alle voorbeeldrecepten
- Bij een schatting staat met welke aannames is gerekend

## 1.1.0
- Foto's van originele recepten toevoegen aan recepten die er al staan, via Instellingen > Zet kopie terug
- Invriezen telt als rusttijd, en voorverwarmen telt niet meer mee als kooktijd

## 1.0.0
- Eerste versie voor Home Assistant
