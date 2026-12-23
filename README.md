# Who’s your philosophical twin?

An adaptive quiz that matches a person to the one philosopher who thinks most like them. It is a plain static site: no accounts or build step, and no server of its own. Everything in `docs/` is the site.

Live at https://brain-camp.github.io/philosophical-twin/. GitHub Pages serves the `docs/` folder of the `main` branch, so pushing a change there updates the site within a minute or two.

To try it on your own computer, open `docs/index.html` in a browser.

If the address ever changes, update the two full addresses near the top of `docs/index.html`; some apps only show a link's picture when its address is complete.

Shared results use `docs/twin/<id>.html`, one small page per philosopher, so that social sites can show whose twin the sender is. `tools/build_data.py` writes them, with the address from `docs/index.html`. The picture on each is `docs/twin/<id>.jpg`, drawn from `tools/twin-image.html`. After changing a name or a portrait, run `python tools/build_data.py`, `node tools/e2e.mjs twins`, then `python tools/build_data.py` again.

## Android app

`android/` packs the same files into an app for Google Play. See [android/README.md](android/README.md).

## Amazon links

The Associates tracking ID is `amazonTag` in `docs/config.js`. Every book link carries it, and the disclosure Amazon requires shows at the foot of the page. The app has its own, `amazonTagInApp`.

## Movement

`docs/motion.js` holds the animations; hover and press effects are at the end of `docs/style.css`. The page always changes first and the movement is laid over it, so nothing waits for an animation. With "reduce motion" switched on in the visitor's system settings, none of it runs.

## Change the content

| What | Where |
|---|---|
| Statements | `data/questions.json` |
| Philosophers and their labels | `data/philosophers.json` |
| The short description of each philosopher | `data/descriptions.txt` |
| Corrections to answers after review | `data/corrections.json` (wins over `data/positions`) |
| Each philosopher's answers, with reasons | `data/positions/<id>.json` |
| The notes shown under a statement, and the line about each book | `data/notes/<id>.json` |
| Portraits | `data/portraits/crops.json` for the framing, then `python tools/make_portraits.py`. To look for new ones: `tools/find_portraits.py`, then `tools/get_portraits.py` |
| The 16 scales on the results page | `SCALES` in `tools/build_data.py` |
| Book covers | `python tools/find_covers.py`, then look at them; bad ones go in `data/cover-fixes.json`. They are shown straight from Open Library, as it asks, and a plain cover is drawn for books it has no picture of |
| How often each philosopher is looked up on Wikipedia | `python tools/find_readers.py` |
| Tag the site's files with a new version, after any change in `docs/` | `python tools/stamp.py` |
| See how many people have landed on each philosopher | `node tools/landings.mjs` |
| Books | `data/books/<id>.json`, then run `python tools/check_books.py` |

Positions that are weak or rest on little evidence have no note, so nothing is shown under them.

To sign the site, fill in `madeBy` and `contact` in `docs/config.js`; both appear at the foot of the page.

Then rebuild the site's data (needs Python with NumPy):

```
python tools/build_data.py
```

A new or reworded statement needs a rating from every philosopher before it means anything, so treat those edits as research, not copy-editing.

## How the matching works

Each philosopher is rated from -3 (strongly disagree) to 3 (strongly agree) on 116 statements, with a confidence for each rating. The engine (`docs/engine.js`) asks which philosopher's ratings best explain the visitor's answers, counting statements the visitor cares about more heavily. After each answer it picks the statement that best separates the philosophers still in the running, and it stops between 15 and 40 answers, once one is clearly ahead. A philosopher with no known view on a statement neither gains nor loses by it.

The final ranking gives equal weight to two things: that evidence, and how well each philosopher fits the visitor's whole outlook, including an estimate for the statements they weren't asked. In simulated quizzes this gives ordinary visitors a closer match than the evidence alone, and followers of one philosopher still get that philosopher.

## How the rarity figures work

"You're in rare company" shows how few people land on the philosopher someone matched with. Each finished quiz adds one to that philosopher's counter and one to the total, once per browser, at [Abacus](https://v2.jasoncameron.dev/abacus), a free public counting service that needs no account. Nothing else is sent: no answers and no identifier, though the service necessarily sees the visitor's internet address. `counter` in `docs/config.js` sets this up, and removing it stops the counting.

Everyone starts with a share of 1,000 landings, in proportion to visits to their English Wikipedia article over sixty days (`data/readers.json`), and real landings are added to those, so the real ones count for more and more. The head start is kept in the site's own files; the counters hold only real people. Until 200 people have finished, the page gives this as the share of quiz takers *expected* to land there. After that it says how many do. The figure is rounded up to the next easy number and never set below the true share of quiz takers, so "less than 0.5%" stays true.

The counters are public, so someone determined could add false landings. A counter nobody touches for about six months is dropped.

The ratings were made by AI research agents from the philosophers' works and standard scholarship: two separate passes, with a third settling the clear disagreements. They are careful readings, not settled facts, and no human scholar has checked them.

The profile on the results page gathers the statements into 16 scales. A visitor sees only some of the statements, so the rest are estimated from how answers go together across all the philosophers (a ten-factor model). In simulated quizzes the estimated places correlate 0.77 to 0.94 with the true ones.

## Portraits

They come from Wikimedia Commons, public domain or under a license that allows reuse. `docs/portraits.html` credits each one, and pictures whose license asks for it are also credited beside the picture and on the share card. Keep both if you change the design. Philosophers with no freely licensed portrait are shown without one.

## Tests

```
node tools/simulate.mjs 1.0        # do simulated followers of a philosopher get that philosopher?
node tools/simulate.mjs crowd      # does anyone come up too often?
node tools/e2e.mjs flow phone      # play the whole quiz in a real browser (also: small, desktop)
python tools/check_neighbours.py   # which philosophers are hardest to tell apart?
```
