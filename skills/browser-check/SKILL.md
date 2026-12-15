---
name: "browser-check"
description: "Use whenever you build or change anything that renders in a browser (HTML, CSS, a web app, a dev server, a chart, an email template) and before saying it works or looks right. There IS a browser here: the `look` command screenshots a page with headless Chromium and reports console errors, and you can view the screenshot. Never report UI work as 'unverified visually' or 'no browser in this environment'."
---

# Checking a page in the browser

This environment has headless Chromium and a `look` command. You can see what
you built: take a screenshot, then read the PNG with the `read` tool. It is
attached to the conversation as an image, and you can look at it.

Do this before telling the person that UI work is done. "The structure checks
out programmatically" is not a check of what the page looks like.

## Look at a page

```bash
look http://localhost:5173                  # a running dev server
look ./dist/index.html                      # a local HTML file
look http://localhost:3000/settings --mobile    # 390x844 phone viewport
look http://localhost:5173 --full           # the whole scrolling page
look http://localhost:5173 --selector "#chart"  # one element only
look http://localhost:5173 --click "button.open-menu" --out /tmp/menu.png
```

`look` prints the HTTP status, title, page size, any horizontal overflow, page
errors (uncaught exceptions), console errors and warnings, failed requests, and
where it saved the screenshot. Then:

```
read /tmp/look-1765790000000.png
```

Look at the image and check it against what was asked: layout, spacing,
overflow, text that is cut off, overlapping elements, colours, empty states,
broken images. Fix what is wrong and look again. Check both a desktop and a
`--mobile` viewport when the page is meant to work on phones.

## When it fails

- `LOAD FAILED`: start the dev server first, and make sure it listens on
  `localhost` or `0.0.0.0` on this machine. Run it in the background so it
  keeps serving while you look.
- Page errors or console errors: treat them as bugs. A page that looks right
  but throws is not done.
- Options: `--width N --height N`, `--wait ms` (extra settle time after load,
  default 500), `--timeout ms` (load timeout, default 30000), `--out file.png`.

## Reporting

Say what you looked at and what you saw, for example: "Checked at 1280x800 and
mobile: the table fits, no console errors." If something still looks off and
you could not fix it, say what and where.
