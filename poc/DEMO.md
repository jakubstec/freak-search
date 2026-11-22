# Demo app — nagranie i liczby (P8)

Ekran porównawczy w `example/` (PoC branding: **freak-search**): **ten sam korpus**, **uczciwy matching**, dwa tory benchmarku.

| Silnik | Co to jest |
| --- | --- |
| **Native (C++)** | `createFrqIndex()` — HybridObject, blob + C++ thread pool |
| **Native worklet** | `searchOnRuntime()` — Worker Runtime dispatch (P9) |
| **fuse.js 7.5** | Bitap na JS thread (Hermes) — tor **Fuzzy** |
| **JS includes** | `filter` + `includes` — tor **Exact** |

Wspólne parametry: `limit=20`, `threshold=0.6` (fuse default). Oba silniki fuzzy skanują korpus i zwracają top 20 — porównanie jest uczciwe.

---

## UI

Copy po angielsku. Sterowanie:

1. **Track** — **Fuzzy typeahead** (native + fuse) lub **Exact substring** (native + includes).
2. **Engines** — tylko silniki z aktywnego toru (includes nie w fuzzy — nie znajduje literówek).
3. **Corpus size** — 1k / 10k / 40k.
4. **C++ threads** — chipy 1 / 2 / 4 (tylko native).
5. **Query** — chipy zapytań dla toru (fuzzy: `jhon`, `john sm`, `zzzznotfound`; exact: `John Smith`).
6. **Run 20×** — wybrane query, 20 iteracji. **Użyj tego do nagrania demo.**
7. **Run all in track** — wszystkie query w torze, 12× każde.
8. **JS thread burst** — 20× typo query back-to-back: sync native / worklet / fuse / includes. **Metryka concurrency (P9).**
9. **Live typeahead** — `searchOnRuntime` (worklet), debounce 50 ms, top 8 nazw + wall clock.
10. Karty: p50, p95, **returned hits** + `× slower` tylko między porównywalnymi silnikami w tym samym torze.
11. **Log** — `track=…` lub `occupancy burst` + wyniki do skopiowania.

Benchmark **nie startuje sam**. fuse.js oddaje JS thread między iteracjami.

---

## Threshold — co to jest

fuse score: **0 = idealny, 1 = brak matcha**. `threshold: 0.6` = weź wszystko ze score ≤ 0.6. To default fuse.js — nie suwak w demo. Niższy próg = mniej trafień, wyższy = więcej szumu. Nie wpływa na porównanie native vs fuse przy tym samym 0.6.

---

## Nagranie

### Przygotowanie

1. **Fizyczny iPhone** (nie symulator).
2. **Release build** (Debug zawyża JS).
3. Do Not Disturb, jasny ekran.

### Release build

```bash
export PATH="/opt/homebrew/opt/ruby/bin:$PATH"

cd example
npm install
cd ios && bundle exec pod install && cd ..

npx react-native run-ios --configuration Release --device "Nazwa iPhone'a"
```

### Scenariusz nagrania (~60 s)

1. Uruchom appkę (Release).
2. Track: **Fuzzy typeahead** (domyślny).
3. Corpus: **40k**, threads: **1**.
4. Query: **jhon** (domyślny).
5. Opcjonalnie: **Live typeahead** (worklet) — wpisz typo query, wyniki w ms.
6. Dotknij **Run 20×** (latency gate P8).
7. Dotknij **JS thread burst** — pokaż `js blocked` worklet ≈ 0 vs fuse ≈ sekundy.
8. Pokaż kartę Typo — native p50 vs fuse p50, oba **20 returned**.

**Slajd latency (P8):** „40k, typo-tolerant, top 20 — native ~31 ms vs JS fuzzy matcher ~1.7 s.”

**Slajd concurrency (P9):** „Worker runtime dispatch — JS thread blocked ~X ms vs ~Y s on JS matcher.”

### Co skopiować do `poc/RESULTS.md`

**P8 latency** — z logu po Run 20×:

```
track=fuzzy · limit=20 · threshold=0.6
Corpus: 40k, iterations 20
native p50 / fuse p50 / returned
```

**P9 occupancy** — z logu po JS thread burst:

```
occupancy burst · query "…" · corpus 40,000 · 20×
native sync / worklet / fuse — js blocked p50 + wall p50
```

Osobna sekcja „On-device” — nie mieszaj z desktopem.

---

## Szybka ściąga

| Akcja | Kiedy |
| --- | --- |
| **Fuzzy + Run 20× @ 40k** | Nagranie latency (P8) |
| **JS thread burst @ 40k** | Nagranie concurrency (P9) |
| **Live typeahead (worklet)** | Pokazanie dispatch + picker |
| **Exact track** | native vs includes na `John Smith` |
| **Threads 4** | Test puli (fuse/includes bez zmian) |

---

## Znane ograniczenia PoC

- Ranking top-20 nie jest bit-identyczny z fuse (overlap ~7/20 na typo w desktop diff).
- fuse @ 40k nadal wolny; UI oddaje klatki między iteracjami.
- Ingest mierzony tylko dla native.
