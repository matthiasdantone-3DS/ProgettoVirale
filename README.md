# Progetto Virale

**Sito online:** https://matthiasdantone-3ds.github.io/ProgettoVirale/

Simulatore interattivo in italiano che spiega con un esempio cosa si rompe per primo quando un progetto diventa virale.

- Cursore degli utenti da **10 a 1.000.000** (scala logaritmica).
- Quattro risorse con numeri calcolati davvero: **database**, **server (CPU)**, **memoria**, **banda**.
- Per ogni collo di bottiglia c'è il pulsante che aggiunge il pezzo giusto: **database separato**, **secondo server**, **cache**, **copia di lettura**, **coda**, **CDN**.
- Grafico del carico delle quattro risorse che migliora quando aggiungi un pezzo.
- Scheda finale con le **lezioni imparate**.

## Come si usa

Apri il sito pubblicato con GitHub Pages (oppure apri `index.html` in un browser). Non servono account, server o installazioni: tutto è calcolato nel browser.

## Struttura

- `index.html` — pagina del simulatore
- `css/style.css` — grafica responsive (telefono e computer)
- `js/app.js` — modello di calcolo, grafico e interazioni

## Nota

È un modello semplificato a scopo didattico: le formule sono fisse e servono a capire il concetto di collo di bottiglia, non sono misure reali.

Realizzato per Matthias Dantone, classe 3DS informatica, Istituto Tecnico Buonarroti di Trento.
