# Third-party notices

## OpenWhispr

The voice transcription error classification in `apps/web/src/messaging/voice-speech.ts` is
adapted from [OpenWhispr](https://github.com/OpenWhispr/openwhispr), commit
`3e66bd21004471bd41209bc27c8ba8bc5676215b`, under the MIT license:

Copyright (c) 2024 OpenWhispr Team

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

## unperfect

The storefront live host (`services/api/src/live-host/`, `apps/web/src/live-host/live-stream.ts`,
`apps/web/src/LiveHostFeed.tsx`) adapts the Director streaming logic, showrunner prompt and feed
from [unperfect](https://github.com/sudhir-b/unperfect), commit
`3a237ca51700519e37a2d864122a55b0a82e61db`, under the MIT license:

Copyright (c) 2026 Sudhir Balaji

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

## Receipt OCR

The active on-device scanner uses these pinned packages (licenses from their package manifests):

- Tesseract.js 7.0.0: Apache-2.0.
- tesseract.js-core 7.0.0: Apache-2.0.
- @tesseract.js-data/eng 1.0.0: MIT package, distributing the selected English data assets.

Preserve upstream notices for worker/WASM/language assets when publishing them. Asset provenance and version markers live in `apps/web/src/offline-ocr-assets.ts` and `apps/web/vite.config.ts`; see `docs/ocr-licensing.md`.

The retired Python OCR-worker dependencies are no longer part of the receipt scanner. Online receipt images use the existing OpenRouter-backed model and may incur provider charges; its terms are separate from these open-source OCR packages.

## Authentication

- libphonenumber-js 1.13.9 — MIT — E.164 parsing and normalization.
- @simplewebauthn/server 13.3.2 — MIT — WebAuthn/passkey ceremony validation.
- @simplewebauthn/browser 13.3.0 — MIT — browser passkey ceremony support.

Phone numbers are normalized only; the authentication system does not perform SMS verification.

## Optional on-device AI models

Grogoni can download these optional GGUF weights directly from Hugging Face into private device
storage. The weights are not distributed in this repository or uploaded to Grogoni:

- HuggingFaceTB SmolLM2 360M Instruct GGUF — Apache License 2.0.
- Qwen Qwen2.5 0.5B Instruct GGUF — Apache License 2.0.
- Qwen Qwen2.5 1.5B Instruct GGUF — Apache License 2.0.

The in-app catalog links to each upstream model card and license. Custom models are user-supplied;
their licenses and commercial-use terms remain the user's responsibility.

## Android MMS PDU codec

The Android application vendors the AOSP ApiDemos MMS PDU codec under
`apps/android/app/src/main/java/com/example/android/mmslib`. Copyright (C) 2007–2008
Esmertec AG and The Android Open Source Project. Licensed under Apache License 2.0;
original source headers, the license and pinned provenance are included in that directory.

## WhatsApp Linked Devices transport

Grogoni ships no WhatsApp protocol library. The connector talks over HTTP to a separately
installed, self-hosted [OpenClaw](https://github.com/openclaw/openclaw) gateway (MIT), which the
operator installs and licenses on their own host. The `integrations/openclaw-grogoni-bridge`
plugin is Grogoni's own code.

## Chat interaction patterns

- DeepSeek Chat Demo (https://github.com/deepseek-ai/chat-demo, commit 5d5dd754) — MIT, Copyright
  (c) 2026 DeepSeek — reference for the sibling reply-version pattern (previous / next, "n of m").
  No source code from that project is included in Grogoni: reply versions
  (`docs/architecture/conversation-reply-versions.md`) are an independent implementation with a
  different data model.

## Android SMS Gateway

Grogoni integrates over HTTP with [Android SMS Gateway](https://github.com/capcom6/android-sms-gateway)
(app v1.79.5) and its [server](https://github.com/android-sms-gateway/server) (v1.54.0), both
licensed under the Apache License, Version 2.0. Grogoni does not include or redistribute their
code, APK or images. The request and webhook formats in `services/api/src/messaging/sms-gateway/`
and `tests/fixtures/fake-android-sms-gateway.ts` follow their public API documentation.

Copyright the Android SMS Gateway authors. Licensed under the Apache License, Version 2.0; you may
not use their software except in compliance with the License. You may obtain a copy at
<https://www.apache.org/licenses/LICENSE-2.0>. Their software is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.

## 3D market

The 3D market (`apps/web/src/market`) bundles this package (license from its package manifest):

- three 0.128.0: MIT, Copyright 2010-2021 three.js authors.
