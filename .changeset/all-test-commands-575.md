---
"@craftorio/engine": minor
---

The suite runs every test command of a project, each in its folder (the root's, else each subfolder's one level down), and says which ran; PHP (composer, PHPUnit), Ruby (RSpec, minitest) and a Makefile's `test` target are found too, pytest runs with `python3` where there is no `python`, Python dependencies are installed in each checkout's `.venv` (a round with missing modules says so), the suite gets `CI=true`, and a command the person typed always wins (#575).
