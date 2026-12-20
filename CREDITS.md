# Credits / Acknowledgements

AMATE is a modified version of QM. Most of the source in this repository was written by the QM contributors, and AMATE would not exist without their work. Thank you.

AMATE は QM の改変版です。この repository のソースの大半は QM の貢献者が書いたもので、その仕事がなければ AMATE はありません。感謝します。

## QM: the engine AMATE is built on

- Project: https://github.com/yc-software/qm
- Based on: upstream commit `bba5fd088bf613f890eee9b0360be99b8beea081`
- License: MIT
- What AMATE changes: the organization layer under `deploy/layers/amate/`, the requirement ledger under `.vicara/`, and changes to core, plugins, CLI, tests and documents. Files that were not changed are as upstream published them.

This acknowledgement states where the code comes from. It does not mean that the QM contributors, or any organization connected to them, endorse AMATE.

The copyright notice and permission notice of QM, as required by its license:

```
MIT License

Copyright (c) 2026 QM contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The changes made in AMATE are copyright (c) 2026 RISA Inc. and are under the same MIT license ([`LICENSE`](./LICENSE)).

## Dependencies

Runtime and development dependencies are npm packages recorded in `package.json` and the lockfiles of each package in this repository; each keeps its own license.

## pi-ai (bundled)

`vendor/pi-ai/` and `deploy/layers/amate/vendor/earendil-works-pi-ai-0.82.0-qm.7-amate.1.tgz` contain a patched build of pi-ai 0.82.0 ([earendil-works/pi](https://github.com/earendil-works/pi), `packages/ai`). pi-ai is under the MIT License:

```text
MIT License

Copyright (c) 2025 Mario Zechner

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
