/* ------------------------------------------------------------------
   Turfli: send website form submissions to GoHighLevel.

   HOW IT WORKS
   The form still submits to Netlify exactly as before. This script
   additionally posts a copy to the GoHighLevel inbound webhook. If
   GoHighLevel is unreachable the form still works and Netlify still
   stores the submission, so a lead can never be lost because of this.

   WHY IT POSTS TO OUR OWN DOMAIN
   The browser cannot post straight to GoHighLevel. A cross-site POST
   with a JSON content type needs a permission check first, and the form
   navigates to /thanks/ before that finishes, so the request is dropped
   silently. Instead this posts to a small function on turfli.com, which
   forwards it on server to server.

   PAYLOAD SHAPE
   The existing GoHighLevel workflow reads fields as
       inboundWebhookRequest.payload.data.<field>
   which is the shape Netlify's own outgoing webhook sends. This script
   sends the same shape so the workflow needs no rebuilding.

   The same fields are also repeated at the top level, and common name
   variants are included as aliases, so the workflow keeps working
   whichever reference style its actions happen to use.
------------------------------------------------------------------ */
(function () {
  "use strict";

  var ENDPOINT = "/.netlify/functions/ghl-forward";

  if (!ENDPOINT) return;

  // field -> extra keys carrying the same value, so the workflow can
  // reference whichever spelling it was built against.
  var ALIASES = {
    "first-name": ["first_name", "firstName", "name"],
    "last-name":  ["last_name", "lastName"],
    "notes":      ["message"],
    "project-type": ["project_type", "service"]
  };

  function sourceFallback() {
    var p = (location.pathname || "/").replace(/^\/|\/$/g, "");
    return p ? "site-" + p.replace(/\//g, "-") : "site-home";
  }

  function collect(form) {
    var data = {};

    new FormData(form).forEach(function (value, key) {
      if (key === "form-name") return;
      if (typeof value !== "string") return;
      value = value.trim();
      if (!value) return;
      data[key] = value;
    });

    // add aliases
    Object.keys(ALIASES).forEach(function (canonical) {
      if (!(canonical in data)) return;
      ALIASES[canonical].forEach(function (alias) {
        if (!(alias in data)) data[alias] = data[canonical];
      });
    });

    data.form_name = form.getAttribute("name") || "unknown";
    data["form-name"] = data.form_name;
    if (!data.source) data.source = sourceFallback();
    data.page_url = location.href;
    data.page_title = document.title;
    data.submitted_at = new Date().toISOString();

    // Netlify-shaped body, with a flat copy alongside it.
    var body = {
      payload: {
        data: data,
        form_name: data.form_name,
        site_url: location.origin,
        created_at: data.submitted_at
      }
    };
    Object.keys(data).forEach(function (k) {
      if (!(k in body)) body[k] = data[k];
    });

    return body;
  }

  function send(form) {
    var body;
    try {
      body = collect(form);
    } catch (e) {
      return; // never block the submission
    }

    try {
      fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        // keepalive lets the request finish after the browser has
        // already navigated to /thanks/.
        keepalive: true,
        mode: "same-origin"
      }).catch(function () { /* silent: Netlify still holds the lead */ });
    } catch (e) { /* silent */ }
  }

  document.addEventListener(
    "submit",
    function (e) {
      var form = e.target;
      if (!form || form.tagName !== "FORM") return;
      if (!form.hasAttribute("netlify") && !form.hasAttribute("data-netlify")) return;
      send(form);
      // No preventDefault: the normal Netlify submission continues.
    },
    true
  );
})();

/* ------------------------------------------------------------------
   Turfli: GoHighLevel call tracking (number pool).

   Loads the number pool script, which swaps the phone number shown on
   the page for a tracking number so the call is attributed to the ad
   or page that produced it. The call still rings the same line.

   This lives here, rather than in each page, so every page that loads
   this file gets call tracking. It is wrapped so that a failure here
   can never affect the form forwarding above, and it skips a script
   the page already loads directly.
------------------------------------------------------------------ */
(function () {
  "use strict";

  var SOURCES = [
    "https://backend.leadconnectorhq.com/appengine/loc/f5CR8vY1MBaywM65vzUF/pool/6TYuQMao6ouVPh1VGE4e/number_pool.js",
    "https://backend.leadconnectorhq.com/appengine/js/user_session.js"
  ];

  try {
    SOURCES.forEach(function (src) {
      if (document.querySelector('script[src="' + src + '"]')) return;
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      document.head.appendChild(s);
    });
  } catch (e) {
    /* silent: call tracking is never worth breaking a page for */
  }
})();
