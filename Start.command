#!/bin/zsh
cd "${0:A:h}" || exit 1
if [[ ! -x .venv/bin/python ]]; then
  /Library/Frameworks/Python.framework/Versions/3.11/bin/python3.11 -m venv .venv || exit 1
fi
.venv/bin/python scripts/run.py && open reports/vision.html
