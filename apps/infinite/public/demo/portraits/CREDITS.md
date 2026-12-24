# Studio Vela's eight sitters — where the photographs came from

**The licence asks for nothing. This file exists anyway.** Eight people put their faces on the
internet under a grant that lets anybody use them silently; eight photographers took the pictures.
Naming them is the only thing that puts them on the page, so we name them — here, in
`src/demo/portraits.ts`, and in a `Photo credits` line in the shop's own footer.

## What was checked, for every one of the eight

Each photo's own Unsplash page was opened and read before the file was downloaded:

- **Unsplash License**, the standard one — never **Unsplash+**, which is a different grant with its
  own terms and is marked as such on the page.
- **No "editorial use only"** note, and no collection carrying extra terms.
- **An adult sitter**, a plain or soft backdrop, no logos, nobody famous, and nothing that reads as a
  mugshot or an advertisement.

## The eight

| File | Photographer | Source | Licence |
|---|---|---|---|
| `mariana` | Jake Nackos | <https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI> | Unsplash License |
| `idris` | Alex Suprun | <https://unsplash.com/photos/man-in-black-button-up-shirt-ZHvM3XIOHoE> | Unsplash License |
| `yuki` | Aiony Haust | <https://unsplash.com/photos/woman-wearing-black-crew-neck-shirt-3TLl_97HNJo> | Unsplash License |
| `teodora` | Mónica Solís | <https://unsplash.com/photos/close-up-black-and-white-portrait-of-an-elderly-woman-Y9mprsulxiw> | Unsplash License |
| `amadou` | Dorrell Tibbs | <https://unsplash.com/photos/smiling-man-wearing-brown-t-shirt-UHtIqPrSR_M> | Unsplash License |
| `greta` | Jessica Felicio | <https://unsplash.com/photos/smiling-woman-wearing-black-top-YEbFUPYfUlo> | Unsplash License |
| `tomas` | McFollis | <https://unsplash.com/photos/young-man-in-grey-turtleneck-posing-against-green-background-SsS0s6D38OQ> | Unsplash License |
| `nour` | Vitaly Gariev | <https://unsplash.com/photos/an-older-asian-man-wearing-a-plaid-shirt-pWPFsDXgt04> | Unsplash License |

The first names in `portraits.ts` — Mariana, Idris, Yuki and the rest — are **Studio Vela's fiction**,
not the names of the people in the frames. That is why the `alt` text in `portraits.ts` describes the
photograph and never the fictional sitter: a screen-reader user gets told what is in the picture, not
a stranger's invented name as though it were theirs.

## The two files each sitter has, and what they weigh

Downloaded from `images.unsplash.com` at `?w=900&h=1125&q=80&fm=jpg&fit=crop&crop=faces` — the
`h`/`crop=faces` pair so all eight arrive as the same 4:5 frame with the face in it, which is what
lets the portfolio grid be a grid rather than eight different shapes. Derivatives made with macOS
`sips` and nothing else:

```sh
sips -s format jpeg -s formatOptions 78 --resampleHeightWidthMax 900 <slug>.jpg   # 720 × 900
sips -c 720 720 --cropOffset 60 0 <slug>-320.jpg                                  # square, a little above centre
sips -s format jpeg -s formatOptions 78 --resampleHeightWidthMax 320 <slug>-320.jpg
```

The crop offset is 60 px above the square's centre because a face-centred 4:5 frame puts the eyes
high, and a true centre crop takes a slice of chin and collar.

| File | Bytes | | File | Bytes |
|---|---:|---|---|---:|
| `mariana.jpg` | 90,415 | | `mariana-320.jpg` | 19,768 |
| `idris.jpg` | 103,430 | | `idris-320.jpg` | 17,926 |
| `yuki.jpg` | 79,069 | | `yuki-320.jpg` | 16,325 |
| `teodora.jpg` | 82,079 | | `teodora-320.jpg` | 19,138 |
| `amadou.jpg` | 105,698 | | `amadou-320.jpg` | 23,129 |
| `greta.jpg` | 63,669 | | `greta-320.jpg` | 13,910 |
| `tomas.jpg` | 78,277 | | `tomas-320.jpg` | 15,354 |
| `nour.jpg` | 115,580 | | `nour-320.jpg` | 24,323 |

**868,090 bytes in this folder**, sixteen files. Every 720 × 900 is under 120 KB and every 320 × 320
is under 25 KB. `amadou` is the one exception to `formatOptions 78`: it is a grainy, under-lit frame
whose noise costs a JPEG dearly, and it needed **55** to come under the ceiling — visibly identical at
the size it is drawn, and a budget that bends for one file is not a budget.

None of these bytes are in a JavaScript chunk. They are eight ordinary image requests from `public/`,
so the landing's gzipped chunk is the same size it was when the portraits were drawn.

## Swapping them for your own

Drop your files in this folder as `<slug>.jpg` and `<slug>-320.jpg`, and edit `PORTRAITS` in
`apps/infinite/src/demo/portraits.ts` to match. `test/demo-portraits.test.ts` will tell you if a file
is missing or a credit has no source or no licence name.
