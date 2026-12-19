# Site typefaces

Inter (400, 500, 600, 700) and Plus Jakarta Sans (500, 600, 700, 800), served from the site so
that a visit contacts no font service. Both are under the SIL Open Font License 1.1
(`Inter-LICENSE.txt`, `PlusJakartaSans-LICENSE.txt`).

The `.woff2` files are Latin subsets of the static fonts in
`packages/node_modules/@expo-google-fonts/{inter,plus-jakarta-sans}`, made with fontTools:

```sh
pyftsubset <font>.ttf --flavor=woff2 --layout-features='*' --output-file=<name>.woff2 \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212,U+2713"
```

A character outside that set falls back to the system font; add it to the list and rebuild.
