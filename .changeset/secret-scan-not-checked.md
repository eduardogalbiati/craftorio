---
"@craftorio/engine": minor
---

The secret scan now says which of three it is: clean, found something, or not checked, with why (not installed, failed, timed out, turned off, nothing to scan).

When gitleaks is not installed and the run is about to send the change (a push, a pull request, a release), the run asks you first: check again once it is installed, send anyway, or keep it on your computer. A run that keeps the change on your computer does not ask; its end and its notification say that secrets were not checked. A run with gitleaks installed is unchanged.
