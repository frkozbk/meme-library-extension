# The browser extension

"Meme Library" for Chrome, Edge and Firefox. It saves memes from any website
into your library and asks for keywords on the spot.

The extension has a repository of its own. The library it saves into is the
web app, in the repository `meme-library`; "the app" below always means that.

- [What it does](#what-it-does)
- [Build it](#build-it)
- [Load it into a browser](#load-it-into-a-browser)
- [Connect it to an account](#connect-it-to-an-account)
- [The keyword box, and what a web page can see of it](#the-keyword-box-and-what-a-web-page-can-see-of-it)
- [What is sent to the app, and when](#what-is-sent-to-the-app-and-when)
- [Permissions, and what each one is for](#permissions-and-what-each-one-is-for)
- [Tests](#tests)
- [When a site changes](#when-a-site-changes)
- [Known limits](#known-limits)

## What it does

| Where | What you see | What a click does |
|---|---|---|
| Any website | A small **Save** button in the top-left corner of a large picture while the pointer is on it | Saves that picture |
| Any website | Right-click a picture or video: **Save image to Meme Library**, **Save video to Meme Library** | Saves that file |
| X (x.com, twitter.com) | A button at the end of each post's row of buttons (after Share) | Saves the post: its photos, video or GIF |
| Instagram | A **Save** button on a post's picture or video while the pointer is on it | Saves the post |
| YouTube | **Save meme** next to the video title; a **Meme** button beside a Short | Saves the video as thumbnail + link, starting at the moment it is at |
| Post and video pages (X, Instagram, YouTube, TikTok, Reddit, Bluesky, Threads, Imgur, Tenor, Giphy, 9GAG, Pinterest) | Right-click the page: **Save this page to Meme Library**; the popup shows **Save this post / video / page** | Saves what the page is about |

Right after a save a small box appears in the bottom-right corner of the page:
a picture of what was saved, "Saved. What should find it?", and a keyword
field that already has the focus. It opens the moment you click, before the
file has arrived, so you can start typing at once. It behaves like the keyword
box in the app: comma for the next keyword, Backspace removes the last one, Tab
takes the first suggestion, Enter saves and closes, Esc skips (the meme then
waits under "Needs keywords"). If the meme was already in your library it says
so and shows the keywords it has. If nobody touches the box it goes away by
itself after 12 seconds. The box shows up to three rows of keywords (more
scroll inside the field) and up to two rows of suggestions.

The popup (the toolbar icon) shows who is connected, which library saves go
into, the last eight saves, and a settings area: the app's address, the hover
button on/off, and Disconnect.

## Build it

```
npm install      (once)
npm run build
```

This checks the extension's types and writes two folders:

- `dist/chrome` for Chrome, Edge and other Chromium browsers
- `dist/firefox` for Firefox

The two builds are the same code; only `manifest.json` differs. The whole
extension is about 200 kB, of which 70 kB are the two typefaces the app uses.

Options: `npm run build -- --no-check` skips the type check;
`-- --app=https://your.address` builds with another default app address.

**The app's address.** The extension needs to know where the app lives. The
default is the production site on Railway,
`https://web-production-d0cbd1c7.up.railway.app`, set by one constant,
`DEFAULT_APP_URL` in `src/shared/config.ts`. Change that constant when the app
gets its own domain. To use the extension with another copy of the app, build
with `--app=`: `--app=https://web-dev-ae87965a.up.railway.app` for the Railway dev
environment, `--app=http://localhost:3000` for `npm run dev`. Anyone can also
change it in the popup: gear icon, "Meme Library address".

## Load it into a browser

Build first. Then:

**Chrome**
1. Open `chrome://extensions`.
2. Switch on **Developer mode** (top right).
3. Press **Load unpacked** and choose the folder `dist/chrome`.
4. Pin it: puzzle icon in the toolbar, then the pin next to "Meme Library".

**Edge**
1. Open `edge://extensions`.
2. Switch on **Developer mode** (left side).
3. Press **Load unpacked** and choose the folder `dist/chrome`.

**Firefox**
1. Open `about:debugging#/runtime/this-firefox`.
2. Press **Load Temporary Add-on…** and choose the file `dist/firefox/manifest.json`.
3. Firefox asks for access to all websites; allow it (see below why). If the
   Save button does not show up on pages, open `about:addons`, Meme Library,
   **Permissions**, and switch on "Access your data for all websites".

A temporary add-on is removed when Firefox closes. A permanent install needs
the add-on to be signed by Mozilla (addons.mozilla.org); before that, change
the add-on id `extension@meme-library.app` in `manifest.firefox.json`
to one on a domain you own.

After building again: press the reload arrow on the extension's card, and
reload the tabs that were already open.

## Connect it to an account

1. Click the toolbar icon, press **Connect**. A tab opens on the app's page
   `/extension/connect`.
2. If you are not signed in, the app asks you to sign in and then comes back to
   that page.
3. The page shows who is signed in. Press **Connect this browser**.
4. The page says "Connected"; close the tab. The popup now shows your account.

Disconnect: popup, gear icon, **Disconnect this browser**. That removes the
connection in both places: the app deletes this browser's access token
(`DELETE /api/tokens/current`, a request only the token itself can make, and
only for itself), so the token stops working everywhere, and the browser
forgets it. The connection disappears from the list under Settings in the
app. If the app cannot be reached at that moment, the browser forgets the
token anyway and the popup says that the connection is still listed in the
app and has to be removed there. If you remove a connection in the app
instead, the extension notices at the next save and asks you to connect
again.

### How the hand-over works, and why it cannot leak

The extension never uses the website's login cookie. It gets an **access
token** (`ml_…`) that the app creates when you press the button, and sends it
in the `Authorization` header of its own requests.

1. The button calls `POST /api/tokens` from the app's own page. That route only
   answers the signed-in website itself, so a token can only come into being by
   a click on that page.
2. The page hands the token to its own window with
   `window.postMessage(message, window.location.origin)`.
3. The extension has a small script in exactly that page. The browser injects
   it only into `/extension/connect` (and `/app`, see below) of the configured
   app address, only into the tab's own page (never into frames). It passes the
   token to the extension's background through the browser's internal
   extension messaging.
4. The background checks where the message came from before it keeps anything:
   it must come from this extension's own script, from the top frame of a tab
   whose address is exactly `<configured address>/extension/connect` (scheme,
   host and port). It then checks the token's shape, and tries it against
   `GET /api/me` at the configured address. Only then is it stored.

Who could try to get at it, and why they cannot:

- **Another website.** The message is addressed to the app's own origin inside
  one window, so no other site receives it. The page refuses to work inside a
  frame, so it cannot be embedded and clicked through. Other tabs are not
  involved at all.
- **A look-alike page** (another site, or another program on the same computer
  under another port) cannot hand the extension a token of its own to hijack
  your saves: the extension's script is not injected on other sites, and where
  browsers' patterns cannot tell ports apart the background refuses to talk to
  the page. The end-to-end test tries exactly this.
- **Another extension** cannot send messages into this extension (it does not
  listen for outside messages) and cannot read its storage. One caveat that no
  extension can remove: an extension you have allowed to read and change the
  app's website can do there whatever you can, including pressing the button.
  It gains nothing from the token that it does not already have.
- **Web pages in general** never see the token. It is stored in the
  extension's local storage, and in Chromium that storage is additionally
  closed to the scripts the extension runs inside pages
  (`storage.local.setAccessLevel`). Pages only ever get to see the save
  buttons and an empty frame (see the next section).
- **Another server.** The token is only ever sent to the configured address.
  Changing the address in the settings forgets the token first.

The same script also runs on the app's `/app` page for one purpose: the app
lands there after a login, and if that tab was opened by **Connect**, the
script sends it back to the connect page.

## The keyword box, and what a web page can see of it

The keyword box shows things that are yours: your keywords as suggestions,
the keywords a meme already has, what you type, the meme's thumbnail. The web
page you happen to be on must not get at any of it.

Drawing the box into the page is not safe, not even hidden inside a "closed
shadow root" (which is where the extension keeps its buttons). A page's script
can search the page for a word (`window.find`), stretch the text selection
from there (`Selection.modify`) and read the result, shadow root or not. The
first version of the extension drew the box that way, and a page could read
every suggested keyword out of it and type into it.

So the box is now **a page of the extension's own** (`panel.html`, built from
`src/panel`), shown inside a frame. A web page cannot look into a
frame that belongs to someone else. This is how it goes:

1. You press a save button. The extension's script on the page makes up a
   random id, tells the extension's background "a save with this id was
   started in this tab", puts an empty frame in the corner of the page that
   points at `panel.html#<id>`, and gives the frame the keyboard.
2. The keyword box page loads in the frame and asks the background for that
   save. The background answers only when the asker really is the keyword box
   page, inside a frame, in the very tab the save was started in, and no
   other frame has asked for that save before. The browser itself says who is
   asking; a page cannot fake it.
3. From then on the box talks to the background directly: it is told how the
   save went, gets your keywords and the thumbnail, and sends back the
   keywords you type. The memes they go on are the ones the background wrote
   down for that save.
4. The script on the page is told two things only: whether the save worked
   (so the button can show "Saved") and when to take the frame away.

**What a page can see.** That the extension is there (the element
`<meme-library-ui>` it adds, and the words "Save" and "Saved" on the hover
button). That a see-through area of 504 × 300 pixels sits in the bottom right
corner for a while, and when it comes and goes. That the keyboard focus left
the page.

**What a page cannot see.** Any text of the box: no keyword, no suggestion,
nothing you type, not even the box's own headings. No key press made in the
box. The frame itself: it sits in the extension's shadow root, so it is not
among the page's frames and the page has no handle on it. The frame's size
tells nothing either: it is always 504 × 300, whether the box shows one
suggestion or ten keywords, an error, or "Already in your library". Only its
bottom right part is filled by the box; the rest is see-through.

**What a page can still try, and why it does no harm:**

| The page… | What happens |
|---|---|
| covers the box, moves it, or makes it see-through (by styling the extension's element) | You might type or click in a box you cannot see. Whatever is done there only changes the keywords of the meme you just saved, in your own library. Nothing comes back to the page. |
| removes the box | The box is gone. The meme is saved all the same and waits under "Needs keywords". |
| pulls the keyboard away from the box (any page can put the focus on a field of its own) | What you type from then on goes to the page, as it would with any field on that site. You can see it: nothing appears in the box and its border is no longer lit. Nothing that is already in the box can be read this way. |
| makes up key presses, typing commands, clicks or messages with a script | They cannot cross into the frame, and the box listens to no messages from the page. On top of that, the box and all save buttons ignore every event that was not made by a person (`isTrusted`). |
| tricks you into a real click on a Save button, for example with a see-through decoy over it | A real click cannot be told from one you meant. The picture is saved and the box opens, inside the frame, where the page can read nothing. The cost is a meme you did not want; delete it in your library. |
| loads `panel.html` in a frame of its own, or opens it in a tab | It stays empty: no save was started under the id it names. Even with the right id (which a page cannot learn) only the first frame gets the box. |
| tries the same with another page of the extension (the popup) | The browser refuses. `panel.html` is the only file of the extension a web page may load at all. |

The end-to-end test plays such a page: after a real save it searches and
selects its way through everything it can reach, makes up typing and clicks,
and loads the box's address in frames of its own. It gets none of the
keywords and saves nothing.

Two things follow from this design:

- While the box is open, clicks in the see-through part of the frame (roughly
  120 pixels above the box and 64 to its left) land on the frame and not on
  the page. The box closes by itself after 12 seconds when it is not used.
- When a frame cannot be shown (the extension was updated while the page
  stayed open, or a browser lets a site block frames of extensions), the
  extension shows a short notice in the page instead. It says whether the save
  worked and that keywords can be added in the library; it contains nothing
  from the library. Chromium loads the frame even on sites that forbid frames
  in their own rules (tested with a page that sets `frame-src 'none'`).

## What is sent to the app, and when

The extension talks to one server: the app at the configured address. It has
no analytics and no background checks; nothing is sent until you do something.

| When | Request | What it carries |
|---|---|---|
| You open the popup (connected) | `GET /api/me`, `GET /media/…/thumb.webp` | Nothing but the token; the answers are your name, libraries, keywords, and the thumbnails of the last saves |
| You save a picture or video (hover button, right-click) | `POST /api/memes` | The file, the address of the page it was on, the page's title, and the library you chose. The file is downloaded by your own browser first, so it works on sites that would refuse the app's server |
| …and the browser could not download the file | `POST /api/memes/import` | The file's link, for the app to fetch |
| You save a post or a video page | `POST /api/memes/import` | The link, plus a "hint" of what was visible: on X the post's text, author name and handle, profile picture link and the links of its photos (and of a GIF's file); on Instagram the link(s) of the picture on screen, the video link if it is a plain file, the account name and the caption; on YouTube the title, the channel and the current time in the link |
| A save has finished | `GET /api/me`, `GET /media/…/thumb.webp` | Nothing; brings fresh keyword suggestions and the thumbnail for the keyword box |
| You press Enter in the keyword box | `PATCH /api/memes` | The ids of the memes just saved and your keywords |
| You connect | `GET /api/me` | The new token, to check it |
| You disconnect | `DELETE /api/tokens/current` | Nothing but the token; the app deletes it |

Long values are shortened before they are sent, in one place
(`src/shared/clamp.ts`): a post's text to 5,000 characters, a title
to 500, an author's name and handle to 200. A very long post or page title is
saved with its beginning, not refused. (The library itself keeps the first 300
characters of a title.)

On web pages the extension looks at the page only to place its buttons (how
large a picture is, where a post's row of buttons is). That happens inside
your browser and goes nowhere. Nothing from your library is ever put into a
web page: your keywords, the keywords of a meme and its thumbnail are shown
only inside the keyword box, which a page cannot look into (see the section
above). Typing in the box does not reach the page, so its keyboard shortcuts
do not fire. The Save button does not appear inside your library itself.

When a picture offers several sizes (`srcset`), the list is read the way
browsers read it, the largest size is tried first, and the picture exactly as
the page shows it is always the last thing tried, so a larger size that turns
out not to exist does not lose the save.

Kept in the browser: the app's address, the access token, your name, email,
libraries and keywords (so the popup and suggestions appear at once), the
chosen library, and the last 12 saves (their ids, colours, keywords and source
links). While a keyword box is open, the save it belongs to (which tab, which
memes) is written down in the browser's session storage for extensions; it is
gone when the box closes, at the latest when the browser does. Both storages
are closed to web pages and to the script the extension runs on them. Two
things that script needs are kept in the browser's synced extension storage
instead: the hover button setting, and the app's address (which is no secret).
Disconnect removes everything except the address and the hover setting.

## Permissions, and what each one is for

| Permission | Why it is needed |
|---|---|
| `contextMenus` | The three right-click entries |
| `storage` | Remembering the app's address, the access token and the few things listed above |
| `scripting` | Two things: placing the connect script on the app's page (the app's address is a setting, so it cannot be fixed in the manifest), and adding the page script to tabs that were already open when the extension was installed, so a right-click save can show the keyword box there |
| Access to all websites (`http://*/*`, `https://*/*`) | Memes are everywhere: the Save button and the keyword box must be able to appear on any page; the background must be able to download a picture or video from whatever site serves it, with your own access to that site; and it must reach the app at whatever address is configured |

Not requested: `tabs`, `activeTab`, `cookies`, `downloads`, `history`,
`webRequest`, `clipboard…`, `nativeMessaging`, and no access to `file://`
pages. The extension runs its page script only in a tab's main page, not in
frames inside it.

One file of the extension is marked as loadable by web pages
(`web_accessible_resources`): `panel.html`, the keyword box. That is what
lets the box be shown in a frame on a page. It gives pages nothing: loaded by
a page on its own, the box stays empty (see "The keyword box" above). The one
side effect is that a site which tries to load that address can tell that the
extension is installed, which it can also tell from the Save button.

The page script lives in a world of its own: the page cannot see it and it
cannot see the page's scripts. There is one exception, on X only. X sends its
pages as finished HTML and then lets its own scripts take that HTML over; a
button added to a post before that makes X throw the post away and build it
again. Whether a post has been taken over can only be seen from inside the
page's own world, so on x.com and twitter.com a second, tiny script
(`x-probe.js`, half a kilobyte) runs there and answers exactly that question.
It reads nothing else and changes nothing. That is why the buttons on X appear
a moment after the page itself.

No code is loaded from the internet: everything is in the bundle. The two
typefaces (Geist and Bricolage Grotesque, the app's own, licensed under the SIL
Open Font License) ship inside the extension; nothing is fetched from a font
service. The typeface of the Save button is added to a page, under the private
name "Meme Library Sans", the first time one of the extension's buttons is
used there; the keyword box loads it inside its own frame.

For Firefox the manifest declares that the extension transmits website content
(`data_collection_permissions: websiteContent`), which is the honest
description of "sends the meme you chose to your library".

## Tests

- **Unit tests** (`npm test`): link handling
  (including lists of picture sizes as real sites write them), shortening of
  long values, the hover-button rules, the keyword box's behaviour, the rules
  for which frame may show the keyword box, and reading posts out of X,
  Instagram and YouTube markup. The markup comes from hand-written pages in
  `test/fixtures` that mirror the real sites' structure. The project
  has no DOM library, so these tests use a small stand-in
  (`test/mini-dom.ts`).
- **End-to-end** (`npm run e2e`): the test itself is in the web app's
  repository (`e2e/suites/extension.ts` there), because it needs the app
  running; `npm run e2e` here starts it for this checkout. It expects the web
  app next to this folder as `meme-library` (or in `MEME_LIBRARY_DIR`), with
  `npm install` done in both. It builds the extension, loads it
  into Playwright's own Chromium, and uses it against the app: connect, hover
  save, keyword box, duplicates, right-click entries, X, Instagram and YouTube
  stand-ins (the same fixture pages, served under the real addresses), library
  choice, a removed connection, disconnect (the token must be refused by the
  app afterwards). One page plays a hostile website: it tries to read the
  keyword box, to type into it, to press the Save buttons by script and to
  load the box in frames of its own. Screenshots land in the web app's
  `e2e/.output/shots` as `ext-…png`. It needs Playwright's browser once:
  `npx playwright-core install chromium`.
- **The real sites** are not part of either (they need the internet and change
  without notice). `npm run check:live` opens X,
  Instagram, YouTube and Wikipedia signed out with the built extension and
  prints what it finds and what it would send, and whether the keyword box
  showed up in its frame on each of them (these sites forbid foreign frames in
  their own rules). Nothing is logged into and nothing is saved: the script
  plays the library itself and throws the files away.

## When a site changes

Each site has one file that says what its pages look like:

- X: `src/content/sites/x.ts` (and `src/content/x-probe.ts`,
  which knows how X marks the posts its scripts have taken over)
- Instagram: `src/content/sites/instagram.ts`
- YouTube: `src/content/sites/youtube.ts`
- which pages count as "a post or a video": `src/shared/sites.ts`

If a button stops appearing, run the live check above, fix the selectors in
that file, and update the matching fixture and test. When a site integration
cannot find its place it does nothing; right-click and "Save this page" keep
working.

## Known limits

- **Firefox**: the Firefox build passes Mozilla's add-on linter
  (`web-ext lint`) with no errors or warnings, but it has not been run in
  Firefox (none is installed on the build machine). The keyword box uses the
  same design there, built only from things Firefox has (a web-accessible
  page, session storage for extensions, messages to a single frame; all in
  Firefox since version 115, the build asks for 128). Not tried: whether
  Firefox shows the extension's frame on sites whose own rules forbid frames.
  Where it does not, the notice described under "The keyword box" appears
  and the save still works.
- **Signed-in X and Instagram** could not be looked at (no account was used).
  X is known in two layouts: the one it served in December 2026 and the older
  one with `data-testid` attributes; both are covered by tests. Instagram's
  home feed is covered from its long-standing layout, its post pages from the
  live site.
- **Streamed videos** (most videos on X and Instagram, all on YouTube) have no
  file the browser could hand over. X and Instagram videos are fetched by the
  app from the post's link; YouTube is saved as thumbnail and link by design.
- **"Save this page" on the other sites** (TikTok, Reddit, Bluesky, Threads,
  Imgur, Tenor, Giphy, 9GAG, Pinterest) saves the picture or clip the page
  itself names as its preview. Those sites were not checked one by one.
- **Pictures inside frames** get no hover button; right-click still works.
- **"Save this page" after moving around inside a site.** Sites that swap one
  page for another without loading it often leave the first page's preview
  picture in place. The extension then does not trust that preview and sends
  the page's link to the app instead, which reads the page afresh; sites that
  turn the app's server away answer with a message instead of a wrong picture.
- **The keyword box and a real click you did not mean.** A page cannot press
  Save by script, but it can trick a person into a real click. That saves a
  picture you did not want; it shows the page nothing (see "The keyword box").
- A page that shows its own modal window through the browser's `<dialog>`
  feature may cover the keyword box. This was not tested.
