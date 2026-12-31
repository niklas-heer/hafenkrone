# Third-party notices

Hafenkrone itself is not open source. See [LICENSE](LICENSE). The material below comes from other
people and keeps its own license.

## AMD FidelityFX Super Resolution 1

The enlarging filter in [post.wgsl](crates/renderer/src/shaders/post.wgsl) follows
[FidelityFX FSR 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR).

```text
Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

```

## Packages

Each package keeps the license its authors chose. These commands list all of them, including the
packages they use themselves:

```sh
pnpm licenses list
cargo metadata --format-version 1 --manifest-path crates/renderer/Cargo.toml | jq -r '.packages[] | "\(.name) \(.version): \(.license)"'
```
