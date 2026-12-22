# PhishScope 2.0

A Manifest V3 Chrome extension for identifying phishing evidence in web addresses, pages, email messages and QR codes. The extension provides explainable risk points, optional tab monitoring and a local investigation view.

## Try the built-in demonstration

1. Extract this repository or clone it.
2. Open `chrome://extensions` in Chrome 120 or newer.
3. Enable Developer mode, choose **Load unpacked**, and select the `extension/` directory.
4. Open PhishScope and select **Incident replay**. Run the suspicious sample (email 100, QR 71, page 100), select **Save & connect**, then compare the normal control (0, 0, 0).

The built-in demonstration uses reserved example addresses, simulated mail and inert forms. It works offline without Node.js. Use the local practice server (`node demo/serve.mjs`) for the optional real-toolbar exercise.

## What the detector checks

- URL structure, registrable domain, look-alike names, redirects, HTTPS and optional RDAP date.
- Login form field types, submission destination and brand identity. Typed credential values are excluded.
- Email metadata, authentication header claims, displayed link mismatch and local QR image decoding.
- Explainable 0–100 risk score, case correlation, local watchlists and batch review.

Site monitoring requires opt-in host permissions. Core detection runs locally. A low score cannot certify that a site or email is safe.

## Develop and verify

Node.js 20+ is required for builds. Install pinned dependencies and run:

```sh
npm ci
npm run check
npm test
npm run build
npm run test:browser
npm run test:live
npm run release
npm run test:package
node Evidence/check-demo.mjs
```

The browser scripts use isolated Chrome for Testing profiles. Set `PHISHSCOPE_CHROME` to the local executable path if necessary. See Evidence/README.txt for the frozen evaluation instructions.

## Evaluation

The domain classifier was evaluated on 37,424 held-out UCI PhiUSIIL addresses (90.43% precision, 42.13% recall at threshold 0.49). This is classifier performance. The paired URL-engine test found 3,973 phishing URLs with the model enabled versus 1,170 without it at the 30-point review threshold, with four legitimate URLs flagged in each run. At the 65-point high-risk cutoff the URL-only engine found only 76 of 17,092 phishing addresses. Page and email findings were evaluated through controlled examples.

See [aggregate counts](Evidence/results.json), [comparison rates](Evidence/summary.csv), and [test log](Evidence/test-log.txt). The original URL corpus is excluded. Dataset and dependency credits are in [third-party notices](extension/third-party.txt).
