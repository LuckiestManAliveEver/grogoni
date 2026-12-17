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

## Further source reconciliation

Grad's [self-hosting guide](https://github.com/Gradiated/grad/blob/81117c9282d8af67877f947bd48f51ab08dd5076/docs/SELF_HOSTING.md) describes PostgreSQL 17 for metadata and queues, S3-compatible storage for shared workers, scoped workspace API keys and separate worker credentials. Local mode binds to loopback and can run tiny test models on CPU. Workers use leases in the inspected trainer code; this does not establish fair scheduling or end-to-end recovery for Grogoni jobs. Self-hosted `grad-server` is a training/evaluation control plane, not a serving service; the SDK's `deploy` explicitly requires Cloud. Grogoni must own and verify its deployment and rollback gates even if a provider offers promotion.

The [artifact specification](https://github.com/Gradiated/grad/blob/81117c9282d8af67877f947bd48f51ab08dd5076/docs/ARTIFACT_FORMATS.md) describes versioned `.grad.tar.gz` bundles, file checksums, base revision and provenance; formats include PEFT LoRA, merged safetensors, encoder, router and decision bundles. A LoRA adapter needs its exact compatible base. A future importer must validate archive paths, members, size, version, checksums and format before registration; integrity hashes alone do not establish publisher authenticity. Signed Grogoni manifests and runtime conversion remain unimplemented.

The self-hosted authentication code attaches workspace and scopes to principals. This is useful evidence of an intended boundary, but does not prove that every dataset, artifact, operation, download URL or worker path is isolated in a deployed instance. Verify cross-workspace access with real credentials and configuration before processing private data. Provider retention, backup deletion, artifact deletion and the handling of information learned in weights remain open.

## Privacy design requirements

The [Kenyan Data Protection Act](https://odpc.go.ke/wp-content/uploads/2024/02/TheDataProtectionAct__No24of2019.pdf) and [ODPC guidance on data-subject rights](https://odpc.go.ke/rights-of-a-data-subject/) require assessment of lawful processing, purpose limitation, minimization, retention, rights and applicable cross-border safeguards. Document the controller/processor roles, lawful basis for each source and transfer, notices, consent where applicable, impact assessment and processor terms before production use. An owner's authorization to train does not by itself establish consent or another lawful basis for all customer communications. Verify current legal requirements with qualified counsel. Source-record deletion must not be represented as erasure from trained weights; track lineage and retire/retrain affected artifacts where required.

## Local-only planning check (2026-12-17)

With the owner's direction to use disposable data and no paid service, the published Grad **0.5.0** Linux CLI archive was downloaded and matched its published SHA-256 checksum. Its dataset validator accepted six synthetic product-identification records. `grad train --local --device cpu --model test/tiny-qwen3 --recipe sft --thinking off --plan` produced a local plan: 5 training records, 1 evaluation record, batch size 8 and 1 step. Grad warned that this is too little data for a useful model. The displayed Cloud estimate was not a charge and is not a measured local cost. No training was run. `test/tiny-qwen3` is randomly initialized, marked test-only by Grad, and cannot establish production model quality. This CLI release differs from the previously inspected 0.5.1 source tree; pin and verify the version actually integrated.

A subsequent direct Grad 0.5.0 CPU run used `tests/fixtures/shop-intelligence-synthetic.jsonl`, `test/tiny-qwen3`, SFT, one epoch, batch size 2 and `thinking off`. It completed 3 optimizer steps with final reported training loss 6.255 and evaluation loss 6.2387, and produced a `peft_lora` bundle with SHA-256 `eea1cf4fb1985749b693e46e897db982452ab542778ff03b0fc0551912b7516b`. The bundle manifest says `test_only: true` and has no base-model revision; it must not be promoted. These losses are pipeline observations, not task accuracy or a model benchmark. The run used only local synthetic data, incurred no Grad service charges, and did not exercise the Grogoni provider or deployment lifecycle. The artifact remains in the isolated local Grad run directory, not in production storage.
