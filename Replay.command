#!/bin/zsh
set -e
cd "${0:A:h}"
if [[ ! -x .venv/bin/python ]]; then
  /Library/Frameworks/Python.framework/Versions/3.11/bin/python3.11 -m venv .venv
fi
.venv/bin/python scripts/run.py --snapshot
open reports/vision.html
