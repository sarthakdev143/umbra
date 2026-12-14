# Gravitas

This directory holds the [Gravitas](https://github.com/udaysharmadev/Gravitas)
skill, vendored so that every clone of this repository works under the same
evidence rules.

- Upstream: <https://github.com/udaysharmadev/Gravitas>
- Version: 4.0.0
- Licence: MIT (see `LICENSE` next to this file)
- Copyright: Copyright (c) 2026 GRAVITAS Contributors

The runtime itself is not vendored. Install it with:

```bash
python -m pip install git+https://github.com/udaysharmadev/Gravitas.git
```

`tools/install-gravitas.mjs` installs the CLI and copies these skills into the
shared skills directory of the local agent runtime.
