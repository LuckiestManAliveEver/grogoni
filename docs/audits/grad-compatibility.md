# Grad compatibility audit (in progress)

Audited 2026-12-17 against Grad commit `81117c9282d8af67877f947bd48f51ab08dd5076` and Grogoni main `f7877d0a`. This is source inspection, not a connectivity or training test. Grad is beta and its interfaces can change; pin a tested version before integration.

## Verified from source

- `@gradiated/grad` TypeScript SDK is MIT licensed, version 0.5.1 in the inspected tree, and requires Node 20 or later. Grogoni requires Node 22.19.
- `datasets.ts` exposes create, push, list versions, records and delete. `runs.ts` exposes plan, create, status, events, metrics, checkpoints, cancellation, resume and download. `evals.ts` exposes planning, execution and results. `artifacts.ts` exposes upload, import and download; no artifact deletion method was found in that SDK resource. Do not assume provider-side erasure until verified independently.
- `recipes.ts` exposes SFT and LoRA, along with other recipes; decision-head implementation exists in the trainer. Verify exact supported API and model combinations before implementation. The README demonstrates LoRA adapter export and vLLM serving; this does not establish browser compatibility.
- The trainer's built-in catalogue includes `qwen/qwen3.5-0.8b`, with a pinned revision. `qwen/qwen3-0.6b` is listed under legacy models, explicitly not offered for new runs. The requested SmolLM2 models were not found in the inspected built-in catalogue; custom model support and suitability remain unverified.
- SDK `apiKey` and `baseURL` options support configured hosted or self-hosted endpoints; keys must remain server-side. Source supports local CPU, MPS, CUDA and ROCm selection; CUDA QLoRA needs compatible hardware and dependencies. No GPU size or cost estimate has been verified for this project.
- The UI contains datasets, run details, comparison, artifacts, trainers and usage pages. Their existence does not verify a tenant isolation contract.

## Open gates

Confirm deployed Grad version, service authentication and tenant isolation, data processing and retention terms, dataset and artifact deletion semantics including backups, model-specific licences, supported formats and runtime conversion, scheduling, GPU capacity and actual cost. No credentials, hosted service connectivity, training run, model benchmark or deployment has been verified. Private shop data must not be sent to Grad until authorization, isolation and retention requirements are established.

Sources: [Grad repository](https://github.com/Gradiated/grad/tree/81117c9282d8af67877f947bd48f51ab08dd5076), especially `sdks/typescript/src/resources`, `server/trainer/grad_trainer`, `server/ui/src`, and `LICENSE`.
