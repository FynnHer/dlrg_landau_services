---
name: cookie-location-save-restore
description: Saving and restoring the map position (localStorage, formerly a cookie)
metadata:
  type: project
---

**Implementation:** `saveView` and `restoreView` in `js/main.js` store center, zoom and base map in localStorage on every map move. There are no save or clear buttons.

**Why:** Users return to their last map view. localStorage replaced the cookie because cookies are sent to the server with every request.
