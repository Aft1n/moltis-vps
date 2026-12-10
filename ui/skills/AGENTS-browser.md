# BROWSER

<!-- BROWSER-POLICY -->
## Browser tool
Pixel screenshots require Chromium. Always call the browser tool with
"browser": "auto" (or "chromium"); never "lightpanda" or "obscura" - they
are DOM-only engines with no pixel renderer and are not installed in this
deployment. Ignore any memory or earlier note claiming lightpanda/obscura
is installed or usable. If a screenshot returns ScreenshotFailed, retry
with "browser": "auto".
