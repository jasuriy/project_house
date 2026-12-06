# Log in and sign up on a phone

Date: 2026-12-06. Bek picked design B, "Photo on top", from the board
https://claude.ai/artifact/3wo88Cww4GY87nj5PNg4ZU, without the login line "Pick up where you left off."

## What changes

Only screens narrower than 640px. The desktop pages are unchanged: every box on `/login` and `/signup`
at 1280px has the same position and size as on the live site before this change. The one addition is
the sign-up line, which is hidden on desktop.

- **Photo under the header:** 210px tall, with a dark gradient. The title sits on it, 20px above the sheet.
  - Log in: two people at their desks (`components/account/img/login.jpg`).
  - Sign up: a laptop and monitors full of code (`signup.jpg`).
- **Title:** the `text-door` token (32px on a phone), weight 500, in the band's text colour. The design used 34px; the token is the nearest size that already exists.
- **Sign up only:** the line "One page for every project you make." under the title.
- **The form:** sits on a white sheet with 24px top corners, which overlaps the photo by 24px. The fields, hints, errors, GitHub button and submit button are the same as before.
- **"New to Prostagram? Sign up" and "Already have an account? Log in":** move under the form on a phone, centred. On a desktop they stay under the title.

## Checks

On a production build (test DB):

| Page | Phone | Submit button ends at |
|---|---|---|
| Log in | 390x844 | 574px |
| Sign up | 390x844 | 798px, so it fits on the first screen |

- Nothing scrolls sideways at 390 or 360.
- The photo is not downloaded on desktop. Its box is hidden there, and the image loads lazily.
- On a phone, the switch link keeps `?next=` (`/login?next=%2Fnew` leads to `/signup?next=%2Fnew`).
- At 640px and wider, the boxes match the live site at 640, 768 and 1280.
- Error states at 390 (a GitHub notice, an empty sign-up) stay inside the sheet.
- lint, `tsc --noEmit`, `npm test` and `npm run build` pass.
- **Keyboard order on a phone:** the switch link sits under the form on screen but comes before it in the page. That page order matches the desktop, where keyboard users are.
- **Text on the photo:** the design's gradient (88% to 10%) left 40% of the sign-up title's pixels below 3:1, and 50% of the line's below 4.5:1. Bek chose a darker gradient: 90% at the bottom, 60% at 60% of the height, 20% at the top.
  - Measured on the build, with each text box read pixel by pixel behind the text:

    | Text | Worst pixel | 95% of pixels at least | Needed |
    |---|---|---|---|
    | Log in title | 5.47 | 6.42 | 3 |
    | Sign up title | 4.40 | 4.78 | 3 |
    | Sign up line | 4.43 | 4.71 | 4.5 |

Screenshots: `docs/design/screenshots/auth-phone/`. The `design-*` files are the approved frames; the `app-*` files are the build at 390 and 1280.
